use std::any::Any;
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Write;
use std::sync::Arc;

use commitscape_core::{AuthorId, Index, ParentTable};
use commitscape_metrics::facts::Store;
use commitscape_metrics::{Analysis, Coupling, Options, Span, Window};
use rayon::prelude::*;
use serde::Serialize;
use serde_json::ser::{CompactFormatter, Formatter, Serializer};
use serde_json::Value;

use crate::api;
use crate::lists::{Cut, Cutter};
use crate::pack::Pack;
use crate::report::Report;
use crate::screens::key;

pub mod affiliation;
pub mod ages;
pub mod codeowners;
pub mod companion;
pub mod crowd;
pub mod days;
pub mod deps;
mod dirs;
pub mod facts;
pub mod falls;
pub mod files;
pub mod folders;
pub mod ground;
pub mod head;
pub mod land;
pub mod landscape;
pub mod org;
pub mod outline;
#[cfg(test)]
mod over_time_tests;
pub mod owners_file;
pub mod places;
pub mod releases;
pub mod responses;
pub mod risk;
#[cfg(test)]
mod scripted;
pub mod signals;
pub mod signs;
#[cfg(test)]
mod story_tests;
pub mod vitals;
pub mod waiting;
pub mod yours;

pub type Asked = BTreeMap<String, String>;

pub use crate::presence::ACTIVE_DAYS;

pub const WINDOWED: &[&str] = &[
    risk::PATH,
    codeowners::PATH,
    files::PATH,
    landscape::PATH,
    crowd::PATH,
    days::PATH,
    waiting::PATH,
    folders::PATH,
    land::PATH,
];

pub const UNWINDOWED: &[&str] = &[
    vitals::PATH,
    releases::LIST_PATH,
    releases::PATH,
    releases::RELEASED_PATH,
    releases::COMMITS_PATH,
    risk::TREND_PATH,
    outline::PATH,
    ages::PATH,
    falls::PATH,
    signs::PATH,
];

pub const HEAD_KEYS: &[&str] = &[affiliation::KEY];

pub const GATHERED_KEYS: &[&str] = &[responses::KEY, deps::KEY, owners_file::KEY, signals::KEY];

pub struct Input<'a> {
    pub index: &'a Index,
    pub anchor: i64,
    pub options: Options,
    pub releases: &'a [(String, i64)],
    pub release_commits: &'a [(String, String)],
    pub mainline: &'a [u8],
    pub arrival: &'a [Option<i64>],
    pub parents: &'a ParentTable,
    pub lines_counted: bool,
    pub commit_link: Option<&'a str>,
    pub colours: Cow<'a, HashMap<AuthorId, u8>>,
    pub login_of: Cow<'a, HashMap<AuthorId, String>>,
}

impl<'a> Input<'a> {
    /// What a pack's Sections are worked out from, with its colours and logins converted here.
    pub fn of_pack(pack: &'a Pack) -> Input<'a> {
        let colours = pack
            .colours
            .iter()
            .map(|&(id, colour)| (AuthorId(id), colour))
            .collect();
        let login_of = pack
            .logins
            .iter()
            .map(|(id, login)| (AuthorId(*id), login.clone()))
            .collect();
        Input::of_pack_with(pack, Cow::Owned(colours), Cow::Owned(login_of))
    }

    /// What a pack's Sections are worked out from, with colours and logins already converted.
    pub fn of_pack_with(
        pack: &'a Pack,
        colours: Cow<'a, HashMap<AuthorId, u8>>,
        login_of: Cow<'a, HashMap<AuthorId, String>>,
    ) -> Input<'a> {
        Input {
            index: &pack.index,
            anchor: pack.anchor,
            options: pack.options,
            releases: &pack.releases,
            release_commits: &pack.release_commits,
            mainline: &pack.mainline,
            arrival: &pack.arrival,
            parents: &pack.parents,
            lines_counted: pack.lines_mainline,
            commit_link: None,
            colours,
            login_of,
        }
    }

    /// What a Report's Sections are worked out from.
    pub fn of_report(r: &'a Report) -> Input<'a> {
        let logins = api::logins(&r.index, &r.accounts);
        Input {
            index: &r.index,
            anchor: r.anchor,
            options: r.options,
            releases: &r.releases,
            release_commits: &r.release_commits,
            mainline: &r.mainline,
            arrival: &r.arrival,
            parents: &r.parents,
            lines_counted: r.lines_counted,
            commit_link: r.commit_link.as_deref(),
            colours: Cow::Owned(api::colours(&r.index)),
            login_of: Cow::Owned(api::login_of(&logins)),
        }
    }

    /// The context a Section draws people in for one Window, with no email address.
    pub fn context<'c>(&'c self, window: &'c str) -> api::Context<'c> {
        api::Context {
            window,
            colours: &self.colours,
            releases: self.releases,
            lines_counted: self.lines_counted,
            login_of: &self.login_of,
            emails: false,
        }
    }
}

pub trait Held {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared>;
    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling>;

    /// Where what is worked out from all of an Input is kept, when every Input asked about is of the same pack.
    fn store(&self) -> Option<&Store> {
        None
    }
}

fn kept<T: Any + Send + Sync>(held: &impl Held, make: impl FnOnce() -> T) -> Arc<T> {
    kept_in(held.store(), make)
}

fn kept_in<T: Any + Send + Sync>(store: Option<&Store>, make: impl FnOnce() -> T) -> Arc<T> {
    match store {
        Some(store) => store.keep(make),
        None => Arc::new(make()),
    }
}

pub struct Fresh;

impl Held for Fresh {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared> {
        Arc::new(api::Shared::of(a))
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        Arc::new(risk::coupled(a))
    }
}

/// The people who are Active at the anchor: each Author Identity, never a Bot, with a non-Merge Commit in the 180 days up to it, on the Mainline when `mainline` knows one.
pub fn active(index: &Index, mainline: &[u8], anchor: i64) -> HashSet<AuthorId> {
    crate::presence::Lasts::of(index, mainline, anchor).active(index)
}

/// What an answer is written into once it is worked out.
pub trait Form {
    type Out;

    /// Writes an answer as it is.
    fn write(&self, answer: impl Serialize) -> Option<Self::Out>;

    /// What cuts the lists of the answer to the page asked for; None when they stay whole.
    fn cutter(&self) -> Option<&Cutter<'_>> {
        None
    }

    /// Writes an answer with its lists cut before.
    fn cut(&self, mut answer: impl Serialize + Cut) -> Option<Self::Out> {
        if let Some(cutter) = self.cutter() {
            answer.cut(cutter);
        }
        self.write(answer)
    }

    /// Writes an answer with its lists cut in its JSON.
    fn cut_written(&self, answer: impl Serialize) -> Option<Self::Out> {
        match self.cutter() {
            Some(cutter) => self.write(cutter.value(answer)?),
            None => self.write(answer),
        }
    }
}

/// An answer as JSON, with its lists cut when there is what cuts them.
pub struct ToValue<'c>(pub Option<Cutter<'c>>);

impl Form for ToValue<'_> {
    type Out = Value;

    fn write(&self, answer: impl Serialize) -> Option<Value> {
        serde_json::to_value(answer).ok()
    }

    fn cutter(&self) -> Option<&Cutter<'_>> {
        self.0.as_ref()
    }
}

struct ShortNumbers;

impl Formatter for ShortNumbers {
    fn write_u32<W: ?Sized + Write>(&mut self, out: &mut W, n: u32) -> std::io::Result<()> {
        let digit = |n: u32| b'0' + (n % 10) as u8;
        match n {
            0..10 => out.write_all(&[digit(n)]),
            10..100 => out.write_all(&[digit(n / 10), digit(n)]),
            _ => CompactFormatter.write_u32(out, n),
        }
    }
}

/// The bytes of an answer's JSON, with its lists cut when there is what cuts them.
pub struct ToBytes<'c>(pub Option<Cutter<'c>>);

impl Form for ToBytes<'_> {
    type Out = Vec<u8>;

    fn write(&self, answer: impl Serialize) -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity(1_024);
        let mut to = Serializer::with_formatter(&mut out, ShortNumbers);
        answer.serialize(&mut to).ok()?;
        Some(out)
    }

    fn cutter(&self) -> Option<&Cutter<'_>> {
        self.0.as_ref()
    }
}

fn value(answer: impl Serialize) -> Option<Value> {
    serde_json::to_value(answer).ok()
}

fn number(text: &str) -> Option<f64> {
    text.trim().parse::<f64>().ok().filter(|n| n.is_finite())
}

/// The Window a Section is asked for, as the engine's `window_of` reads it: one of the Report's spans back from the anchor, or any `from`..`to` in seconds, rounded inward to whole seconds.
pub fn window_of(anchor: i64, asked: &Asked) -> Option<(String, Window)> {
    let from = asked.get("from");
    let to = asked.get("to");
    if from.is_some() || to.is_some() {
        let from = match from {
            Some(f) => Some(number(f)?),
            None => None,
        };
        let end = match to {
            Some(t) => number(t)?,
            None => anchor as f64,
        };
        if from.is_some_and(|f| f > end) {
            return None;
        }
        return Some((
            "range".to_string(),
            Window {
                from: from.map(|f| f.ceil() as i64),
                to: end.floor() as i64,
            },
        ));
    }
    let label = asked.get("window").map_or("all", String::as_str);
    let span = Span::from_label(label)?;
    Some((label.to_string(), span.window(anchor)))
}

/// The key a Section's answer is held under: its path and asked params, as `screens::key` writes them.
pub fn key_of(path: &str, asked: &Asked) -> String {
    let params: Vec<(&str, &str)> = asked
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    key(path, &params)
}

fn windowed<F: Form>(
    form: &F,
    input: &Input<'_>,
    held: &impl Held,
    a: &Analysis<'_>,
    label: &str,
    path: &str,
    asked: &Asked,
) -> Option<F::Out> {
    match path {
        risk::PATH => {
            let rank = risk::Rank::of(asked);
            form.write(risk::Risk::page(input, held, a, label, rank, form.cutter()))
        }
        codeowners::PATH => form.cut(codeowners::CodeOwners::of(input, held, a, label)),
        files::PATH => form.write(files::FileTable::page(input, a, label, form.cutter())),
        landscape::PATH => form.write(landscape::Landscape::of(input, a, label)),
        crowd::PATH => form.write(crowd::Crowd::of(input, a, label)),
        days::PATH => form.write(days::Days::of(input, a, label)),
        waiting::PATH => form.write(waiting::WaitingDays::of(input, held, a, label)),
        folders::PATH => form.write(folders::Folders::of(input, a, label)),
        land::PATH => form.write(land::Land::of(input, a, label)),
        _ => None,
    }
}

fn person_in(asked: &Asked) -> Option<AuthorId> {
    asked.get("id")?.trim().parse::<u32>().ok().map(AuthorId)
}

/// An answer worked out when asked, for one person, folder, file or commit.
fn on_demand<F: Form>(
    form: &F,
    input: &Input<'_>,
    held: &impl Held,
    path: &str,
    asked: &Asked,
) -> Option<F::Out> {
    let text = |k: &str| asked.get(k).map_or("", String::as_str);
    if path == facts::COMMIT_PATH {
        return form.write(facts::CommitFacts::of(input, text("sha"))?);
    }
    let (label, window) = window_of(input.anchor, asked)?;
    let a = Analysis::on(input.index, input.mainline, window, input.options);
    match path {
        yours::PATH => form.write(yours::Yours::of(
            input,
            held,
            &a,
            &label,
            person_in(asked)?,
        )?),
        crowd::LIVES_PATH => {
            let ids = risk::person::ids_of(asked.get("ids")?);
            form.write(crowd::Lives::of(input, &a, &label, &ids))
        }
        falls::PARTS_PATH => {
            let id = person_in(asked)?;
            let holding = falls::Holding::of(input, held);
            form.write(falls::PersonParts::of(input, &holding, &a, &label, id)?)
        }
        folders::FOLDER_PATH => form.write(folders::FolderFacts::of(
            input,
            &a,
            &label,
            text("path"),
            person_in(asked),
        )?),
        facts::PATH => form.write(facts::FileFacts::of(
            input,
            held,
            &a,
            &label,
            text("path"),
            person_in(asked),
        )?),
        _ => None,
    }
}

/// The paths of the answers worked out only when asked.
pub const ON_DEMAND: &[&str] = &[
    yours::PATH,
    crowd::LIVES_PATH,
    falls::PARTS_PATH,
    folders::FOLDER_PATH,
    facts::PATH,
    facts::COMMIT_PATH,
];

/// One Section's answer: a Window Section for the Window `asked` names, an unwindowed one for the whole history to the anchor; None for any other path.
pub fn answer(input: &Input<'_>, held: &impl Held, path: &str, asked: &Asked) -> Option<Value> {
    answer_in(&ToValue(None), input, held, path, asked)
}

/// As `answer`, written into the form asked for.
pub fn answer_in<F: Form>(
    form: &F,
    input: &Input<'_>,
    held: &impl Held,
    path: &str,
    asked: &Asked,
) -> Option<F::Out> {
    match path {
        vitals::PATH => form.write(vitals::Vitals::of(input)),
        releases::LIST_PATH => form.cut_written(releases::Releases::of(input, held)),
        releases::PATH => form.cut(releases::answer(input, held, asked)),
        releases::RELEASED_PATH => form.write(releases::released_answer(input, held, asked)),
        releases::COMMITS_PATH => {
            form.write(releases::commits_answer(input, held, asked, form.cutter()))
        }
        risk::TREND_PATH => form.write(risk::RiskTrend::of(input)),
        outline::PATH => form.write(outline::Outline::of(input, held)),
        ages::PATH => form.write(ages::Ages::of(input)),
        falls::PATH => {
            let only = match asked.get("id") {
                Some(_) => Some(person_in(asked)?),
                None => None,
            };
            form.write(falls::Falls::of(input, held, only)?)
        }
        signs::PATH => form.write(signs::Signs::of(input)),
        owners_file::COMPARE_PATH => {
            let (label, window) = window_of(input.anchor, asked)?;
            let a = Analysis::on(input.index, input.mainline, window, input.options);
            let file = asked.get("owners").map(|text| owners_file::OwnersFile {
                path: asked.get("owners_path").cloned().unwrap_or_else(|| {
                    owners_file::PLACES
                        .first()
                        .copied()
                        .unwrap_or_default()
                        .to_string()
                }),
                text: text.clone(),
            });
            form.write(owners_file::OwnersCompared::of(
                input,
                held,
                &a,
                &label,
                file.as_ref(),
            ))
        }
        risk::PERSON_PATH => {
            let (label, window) = window_of(input.anchor, asked)?;
            let id = asked.get("id")?.trim().parse::<u32>().ok()?;
            let a = Analysis::on(input.index, input.mainline, window, input.options);
            let base = risk::person::Base::of(&a, input.anchor);
            let cx = input.context(&label);
            form.cut(risk::RiskPerson::of(
                &a,
                &cx,
                &held.shared(&a),
                &base,
                AuthorId(id),
            )?)
        }
        risk::PEOPLE_PATH => {
            let (label, window) = window_of(input.anchor, asked)?;
            let ids = risk::person::ids_of(asked.get("ids")?);
            let a = Analysis::on(input.index, input.mainline, window, input.options);
            let base = risk::person::Base::of(&a, input.anchor);
            let cx = input.context(&label);
            form.cut(risk::RiskPeople::of(
                &a,
                &cx,
                &held.shared(&a),
                &base,
                &ids,
            )?)
        }
        _ if ON_DEMAND.contains(&path) => on_demand(form, input, held, path, asked),
        _ if WINDOWED.contains(&path) => {
            let (label, window) = window_of(input.anchor, asked)?;
            let a = Analysis::on(input.index, input.mainline, window, input.options);
            windowed(form, input, held, &a, &label, path, asked)
        }
        _ => None,
    }
}

fn asked_written(input: &Input<'_>, path: &str) -> Vec<Asked> {
    if path == releases::PATH || path == releases::COMMITS_PATH {
        releases::written(input)
    } else if path == releases::RELEASED_PATH {
        Vec::new()
    } else if WINDOWED.contains(&path) {
        Span::EVERY
            .iter()
            .map(|s| Asked::from([("window".to_string(), s.label().to_string())]))
            .collect()
    } else {
        vec![Asked::new()]
    }
}

enum Job {
    Answer(&'static str, Asked),
    Risk(Span),
    People(Span),
    Released,
}

fn window_asked(span: Span) -> Asked {
    Asked::from([("window".to_string(), span.label().to_string())])
}

fn risk_written(input: &Input<'_>, span: Span) -> Vec<(String, Value)> {
    let a = Analysis::on(
        input.index,
        input.mainline,
        span.window(input.anchor),
        input.options,
    );
    let lines = risk::Risk::of(input, &Fresh, &a, span.label(), risk::Rank::Lines);
    let complexity = lines.clone().ranked(risk::Rank::Complexity);
    let mut ranked = window_asked(span);
    ranked.insert(
        "rank".to_string(),
        risk::Rank::Complexity.word().to_string(),
    );
    [
        value(lines).map(|v| (key_of(risk::PATH, &window_asked(span)), v)),
        value(complexity).map(|v| (key_of(risk::PATH, &ranked), v)),
    ]
    .into_iter()
    .flatten()
    .collect()
}

fn people_written(input: &Input<'_>, span: Span) -> Vec<(String, Value)> {
    let a = Analysis::on(
        input.index,
        input.mainline,
        span.window(input.anchor),
        input.options,
    );
    let shared = api::Shared::of(&a);
    let base = risk::person::Base::of(&a, input.anchor);
    let holding = falls::Holding::of(input, &Fresh);
    let label = span.label();
    let cx = input.context(label);
    shared
        .contributors
        .iter()
        .take(risk::person::PEOPLE_WRITTEN)
        .flat_map(|c| {
            let id = c.author;
            let mut asked = window_asked(span);
            asked.insert("id".to_string(), id.0.to_string());
            [
                risk::RiskPerson::of(&a, &cx, &shared, &base, id)
                    .and_then(value)
                    .map(|v| (key_of(risk::PERSON_PATH, &asked), v)),
                yours::Yours::of(input, &Fresh, &a, label, id)
                    .and_then(value)
                    .map(|v| (key_of(yours::PATH, &asked), v)),
                falls::PersonParts::of(input, &holding, &a, label, id)
                    .and_then(value)
                    .map(|v| (key_of(falls::PARTS_PATH, &asked), v)),
            ]
        })
        .flatten()
        .collect()
}

/// The Releases list as a Shared Report holds it: each row says whether the Report holds its Release with its default base.
fn with_detail(mut releases: Value, detailed: &HashSet<String>) -> Value {
    if let Some(tags) = releases.get_mut("tags").and_then(Value::as_array_mut) {
        for row in tags {
            let held = row
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|n| detailed.contains(n));
            if let Some(row) = row.as_object_mut() {
                row.insert("detail".to_string(), Value::Bool(held));
            }
        }
    }
    releases
}

/// Every Section key a Shared Report holds with its answer: each Window Section for every Window (the Risk map ranked by lines and by complexity), each unwindowed one, the Releases list with every row, each saying whether its Release is held, the Release of each of the newest 20 tags with its default base, which release holds each of the newest 100 commits on the Mainline, and for every Window, of each of its 30 people with the most commits, the Risk map if they left, their part of the page answers and their parts of the code.
pub fn written(input: &Input<'_>) -> Vec<(String, Value)> {
    let mut jobs: Vec<Job> = WINDOWED
        .iter()
        .chain(UNWINDOWED)
        .filter(|&&path| path != risk::PATH)
        .flat_map(|&path| {
            asked_written(input, path)
                .into_iter()
                .map(move |a| Job::Answer(path, a))
        })
        .collect();
    jobs.extend(Span::EVERY.iter().map(|&s| Job::Risk(s)));
    jobs.extend(Span::EVERY.iter().map(|&s| Job::People(s)));
    jobs.push(Job::Released);
    let detailed: HashSet<String> = releases::written(input)
        .into_iter()
        .filter_map(|a| a.get("tag").cloned())
        .collect();
    jobs.into_par_iter()
        .flat_map_iter(|job| match job {
            Job::Answer(releases::LIST_PATH, asked) => {
                answer(input, &Fresh, releases::LIST_PATH, &asked)
                    .map(|found| {
                        (
                            key_of(releases::LIST_PATH, &asked),
                            with_detail(found, &detailed),
                        )
                    })
                    .into_iter()
                    .collect::<Vec<_>>()
            }
            Job::Answer(path, asked) => answer(input, &Fresh, path, &asked)
                .map(|found| (key_of(path, &asked), found))
                .into_iter()
                .collect::<Vec<_>>(),
            Job::Risk(span) => risk_written(input, span),
            Job::People(span) => people_written(input, span),
            Job::Released => releases::released_written(input)
                .into_iter()
                .filter_map(|(asked, r)| Some((key_of(releases::RELEASED_PATH, &asked), value(r)?)))
                .collect(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    fn asking(pairs: &[(&str, &str)]) -> Asked {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn the_bytes_of_an_answer_are_those_serde_json_writes() {
        let numbers: Vec<u32> = (0..1_100).chain([9_999, 10_000, u32::MAX]).collect();
        let answer = (
            numbers,
            "a \"b\"",
            -7,
            1.5,
            u64::MAX,
            None::<u32>,
            [[0u32; 3]; 2],
        );
        let written = ToBytes(None).write(&answer);
        assert!(written.is_some());
        assert_eq!(written, serde_json::to_vec(&answer).ok());
    }

    #[test]
    fn windows_are_the_reports_spans_or_any_range() {
        let anchor = 1_000_000;
        let w = |pairs: &[(&str, &str)]| window_of(anchor, &asking(pairs));
        assert_eq!(w(&[]), Some(("all".into(), Window::all(anchor))));
        assert_eq!(
            w(&[("window", "30d")]),
            Some(("30d".into(), Window::last(30, anchor)))
        );
        assert_eq!(w(&[("window", "7d")]), None);
        assert_eq!(
            w(&[("from", "10.5"), ("to", "20.5"), ("window", "30d")]),
            Some((
                "range".into(),
                Window {
                    from: Some(11),
                    to: 20
                }
            ))
        );
        assert_eq!(
            w(&[("to", "50")]).map(|(_, w)| w),
            Some(Window { from: None, to: 50 })
        );
        assert_eq!(w(&[("from", "2000000")]), None);
        assert_eq!(w(&[("from", "x")]), None);
        assert_eq!(w(&[("to", "Infinity")]), None);
        assert_eq!(w(&[("from", "NaN")]), None);
    }

    #[test]
    fn people_rows_say_whether_each_person_is_active_quiet_or_gone_and_suspects_how_to_join_them() {
        use scripted::{Script, ANCHOR, ANN, BOB, CAT, DAY};
        let index = Script::new()
            .commits(3, 500, ANN, &["a.rs"])
            .commits(3, 250, BOB, &["b.rs"])
            .commits(3, 20, CAT, &["c.rs"])
            .commit(10, ("dev", "one@example.com"), &["d.rs"])
            .commit(11, ("dev", "two@example.com"), &["d.rs"])
            .index();
        let input = scripted::input(&index, &[]);
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let mut cx = input.context("all");
        let people = api::People::of(&a, &cx, &api::Shared::of(&a));
        let state = |name: &str| {
            people
                .people
                .iter()
                .find(|p| p.person.name == name)
                .map(|p| (p.state, p.last_commit))
        };
        use crate::presence::Presence;
        assert_eq!(
            state("Ann"),
            Some((Some(Presence::Gone), Some(ANCHOR - 498 * DAY)))
        );
        assert_eq!(state("Bob").and_then(|s| s.0), Some(Presence::Quiet));
        assert_eq!(state("Cat").and_then(|s| s.0), Some(Presence::Active));
        assert_eq!(people.suspects.len(), 1);
        assert_eq!(people.suspects[0].people.len(), 2);
        assert_eq!(people.suspects[0].mailmap, "");
        assert_eq!(people.basis.commits, 11);
        assert_eq!(people.basis.wider, None);
        cx.emails = true;
        let named = api::People::of(&a, &cx, &api::Shared::of(&a));
        assert_eq!(
            named.suspects[0].mailmap,
            "dev <one@example.com> <two@example.com>\n"
        );
        let month = Analysis::new(
            &index,
            scripted_month(ANCHOR - 100 * DAY),
            Options::default(),
        );
        let quiet = api::People::of(&month, &input.context("range"), &api::Shared::of(&month));
        assert!(quiet.people.is_empty());
        assert_eq!(quiet.basis.commits, 0);
        assert_eq!(quiet.basis.wider.as_deref(), Some("1y"));
    }

    fn scripted_month(to: i64) -> Window {
        Window {
            from: Some(to - 30 * 86_400),
            to,
        }
    }

    #[test]
    fn keys_are_the_screens_keys() {
        assert_eq!(key_of("/api/vitals", &Asked::new()), "/api/vitals?");
        assert_eq!(
            key_of("/api/release", &asking(&[("tag", "v2"), ("base", "v1")])),
            "/api/release?base=v1&tag=v2"
        );
    }

    #[test]
    fn the_kinds_do_not_overlap() {
        for path in WINDOWED {
            assert!(!UNWINDOWED.contains(path), "{path}");
        }
        for k in HEAD_KEYS.iter().chain(GATHERED_KEYS) {
            let path = k.split_once('?').map_or(*k, |(p, _)| p);
            assert!(
                !WINDOWED.contains(&path) && !UNWINDOWED.contains(&path),
                "{k}"
            );
        }
        assert!(HEAD_KEYS.iter().all(|k| !GATHERED_KEYS.contains(k)));
    }

    fn web_keys() -> String {
        let list = |keys: &[&str]| serde_json::to_string(keys).unwrap_or_default();
        format!(
            "// Generated from crates/commitscape-report/src/sections/mod.rs by its tests. Do not edit.\n\nexport const GATHERED_KEYS: readonly string[] = {};\n",
            list(GATHERED_KEYS)
        )
    }

    #[test]
    fn the_web_apps_gathered_keys_match() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/data/src/sections.ts");
        let now = web_keys();
        if std::env::var_os("COMMITSCAPE_UPDATE_TYPES").is_some() {
            let _ = std::fs::write(&path, &now);
            return;
        }
        let written = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            written == now,
            "packages/data/src/sections.ts is out of date: run COMMITSCAPE_UPDATE_TYPES=1 cargo test -p commitscape-report"
        );
    }

    #[test]
    fn head_sections_are_its_keys_and_none_is_worked_out_from_a_pack() {
        let index =
            match commitscape_index::index_from_scratch(&commitscape_index::ScriptedRepo::new()) {
                Ok(i) => i,
                Err(never) => match never {},
            };
        let head = head::of(&index, &[], 1_751_328_000);
        let keys: Vec<&str> = head.keys().map(String::as_str).collect();
        assert_eq!(keys, HEAD_KEYS);
        let input = Input {
            index: &index,
            anchor: 1_751_328_000,
            options: Options::default(),
            releases: &[],
            release_commits: &[],
            mainline: &[],
            arrival: &[],
            parents: commitscape_core::ParentTable::unknown(),
            lines_counted: false,
            commit_link: None,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(HashMap::new()),
        };
        for k in HEAD_KEYS.iter().chain(GATHERED_KEYS) {
            let path = k.split_once('?').map_or(*k, |(p, _)| p);
            assert_eq!(answer(&input, &Fresh, path, &Asked::new()), None, "{k}");
            assert!(written(&input).iter().all(|(w, _)| w != k), "{k}");
        }
    }
}
