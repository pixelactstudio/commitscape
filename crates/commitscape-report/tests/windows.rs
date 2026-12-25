#![allow(clippy::expect_used, clippy::indexing_slicing)]

#[path = "../../commitscape-metrics/tests/made_up/mod.rs"]
mod made_up;
#[path = "../../commitscape-metrics/tests/plain/mod.rs"]
mod plain;
#[path = "../../commitscape-metrics/tests/support/mod.rs"]
mod support;

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::ops::Range;

use commitscape_core::{
    AuthorId, FileId, HistorySpan, Index, Month, ParentTable, Role, SignatureId,
};
use commitscape_metrics::facts::quarter_of;
use commitscape_metrics::{Analysis, Options, Window, ON_MAINLINE};
use commitscape_report::api::{self, Shared};
use commitscape_report::lists::{self, Ask, Cutter};
use commitscape_report::over_time::{self, Spells};
use commitscape_report::presence::Lasts;
use commitscape_report::sections::risk::{self, MainOwners};
use commitscape_report::sections::{self, Asked, Form, Fresh, Input, ToBytes, ToValue};
use commitscape_report::story;
use serde_json::Value;

use made_up::{Dice, MadeUp};
use plain::{Plain, DAY};

const HALF_YEAR: i64 = 180 * DAY;

type Named = Vec<(String, String)>;

struct Pack {
    made: MadeUp,
    arrival: Vec<Option<i64>>,
    releases: Vec<(String, i64)>,
    release_commits: Named,
    anchor: i64,
}

impl Pack {
    fn of(seed: u64, commits: usize) -> Pack {
        let dice = &mut Dice::new(seed ^ 0x51);
        let mut made = made_up::history(seed, commits);
        let zone = *dice.pick(&[0, 330, -420]);
        for commit in made.index.commits.vec_mut() {
            commit.offset_minutes = zone;
        }
        let bits = &made.mainline;
        let known = !bits.is_empty() && dice.one_in(2);
        let mut arrival = Vec::new();
        if known {
            arrival = made
                .index
                .commits
                .iter()
                .zip(bits)
                .map(|(c, bits)| {
                    let after = dice.below(3 * 86_400) as i64;
                    (bits & ON_MAINLINE != 0).then_some(c.time + after)
                })
                .collect();
        }
        Pack {
            anchor: made.index.commits.last().map_or(support::EPOCH, |c| c.time),
            made,
            arrival,
            releases: Vec::new(),
            release_commits: Vec::new(),
        }
    }

    fn ending(&self, seed: u64, anchor: i64) -> (Pack, Pack) {
        let dice = &mut Dice::new(seed ^ 0x77);
        let commits = &self.made.index.commits;
        let end = commits.partition_point(|c| c.time <= anchor);
        let mut releases = Vec::new();
        let mut release_commits = Vec::new();
        for n in 0..dice.below(6).min(end) {
            let c = &commits[dice.below(end)];
            let name = format!("v1.{n}.0");
            releases.push((name.clone(), c.time + dice.below(86_400) as i64));
            release_commits.push((name, c.id.to_string()));
        }
        releases.sort_by_key(|r: &(String, i64)| r.1);
        let told = |range: Range<usize>| Pack {
            made: cut(&self.made, range.clone()),
            arrival: self.arrival.get(range).unwrap_or_default().to_vec(),
            releases: releases.clone(),
            release_commits: release_commits.clone(),
            anchor,
        };
        (told(0..commits.len()), told(0..end))
    }

    fn input(&self) -> Input<'_> {
        Input {
            index: &self.made.index,
            anchor: self.anchor,
            options: self.made.options,
            releases: &self.releases,
            release_commits: &self.release_commits,
            mainline: &self.made.mainline,
            arrival: (&self.arrival).into(),
            parents: ParentTable::unknown(),
            lines_counted: true,
            commit_link: None,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(HashMap::new()),
        }
    }

    fn knows_its_mainline(&self) -> bool {
        let bits = &self.made.mainline;
        bits.iter().any(|b| b & ON_MAINLINE != 0)
    }

    fn reads_as(&self, other: &Pack, window: Window) -> bool {
        self.knows_its_mainline() == other.knows_its_mainline()
            && self.analysis(window).clock(0) == other.analysis(window).clock(0)
    }

    fn analysis(&self, window: Window) -> Analysis<'_> {
        let made = &self.made;
        Analysis::on(&made.index, &made.mainline, window, made.options)
    }
}

fn cut(made: &MadeUp, range: Range<usize>) -> MadeUp {
    let mut index = made.index.clone();
    let kept = index.commits[range.clone()].to_vec();
    *index.commits.vec_mut() = kept;
    index.span = HistorySpan::of(&index.commits);
    MadeUp {
        index,
        mainline: made.mainline.get(range).unwrap_or_default().to_vec(),
        options: made.options,
    }
}

type Question = (&'static str, Vec<(&'static str, String)>);

fn questions(seed: u64, index: &Index) -> Vec<Question> {
    let dice = &mut Dice::new(seed ^ 0x99);
    let person = dice.below(12).to_string();
    let several = format!("{},{},{person}", dice.below(12), dice.below(12));
    let mut file = || {
        let head = &index.head[dice.below(index.head.len())];
        index.paths.path_lossy(head.file)
    };
    let (one, other) = (file(), file());
    let gone = index.paths.path_lossy(FileId(0));
    let mut out: Vec<Question> = vec![
        ("/api/overview", vec![]),
        ("/api/activity", vec![]),
        ("/api/activity", vec![("person", person.clone())]),
        ("/api/people", vec![]),
        ("/api/person", vec![("id", person.clone())]),
        ("/api/map", vec![("path", String::new())]),
        ("/api/map", vec![("path", "src/".to_string())]),
        ("/api/file", vec![("path", one.clone())]),
        ("/api/file", vec![("path", gone)]),
        ("/api/risk", vec![("rank", "complexity".to_string())]),
        ("/api/risk/person", vec![("id", person.clone())]),
        ("/api/risk/people", vec![("ids", several.clone())]),
        ("/api/lives", vec![("ids", several)]),
        ("/api/yours", vec![("id", person.clone())]),
        ("/api/person/parts", vec![("id", person.clone())]),
        ("/api/falls", vec![("id", person.clone())]),
        ("/api/folder", vec![("path", "src/".to_string())]),
        (
            "/api/folder",
            vec![("path", String::new()), ("id", person.clone())],
        ),
        ("/api/file/facts", vec![("path", other), ("id", person)]),
        (
            "/api/codeowners/compare",
            vec![("owners", "* @someone\n/src/ui/ @other\n".to_string())],
        ),
    ];
    let commits = &index.commits;
    if !commits.is_empty() {
        let sha = commits[dice.below(commits.len())].id.to_string();
        out.push(("/api/commit/facts", vec![("sha", sha)]));
    }
    let more = sections::WINDOWED.iter().chain(sections::UNWINDOWED);
    out.extend(
        more.filter(|p| !p.starts_with("/api/release"))
            .map(|&p| (p, vec![])),
    );
    out
}

fn answer<F: Form>(form: &F, pack: &Pack, window: Window, asked: &Question) -> Option<F::Out> {
    let (path, params) = asked;
    let input = pack.input();
    let text = |name: &str| {
        let found = params.iter().find(|(k, _)| *k == name);
        found.map(|(_, v)| v.clone()).unwrap_or_default()
    };
    let person = || AuthorId(text("id").parse().expect("a number"));
    let a = pack.analysis(window);
    let cx = input.context("range");
    match *path {
        "/api/overview" => form.cut(api::Overview::of(&a, &cx, &Shared::of(&a))),
        "/api/activity" if !params.is_empty() => {
            let made = &pack.made;
            let person = AuthorId(text("person").parse().expect("a number"));
            form.write(api::Activity::of_person(
                &made.index,
                &made.mainline,
                window,
                made.options,
                &cx,
                person,
            ))
        }
        "/api/activity" => form.write(api::Activity::of(&a, &cx, &Shared::of(&a))),
        "/api/people" => form.cut(api::People::of(&a, &cx, &Shared::of(&a))),
        "/api/person" => form.cut(api::Person::of(&a, &cx, &Shared::of(&a), person())?),
        "/api/map" => form.cut(api::MapLevel::of(&a, &cx, &Shared::of(&a), &text("path"))?),
        "/api/file" => form.cut(api::File::of(&a, &cx, &risk::coupled(&a), &text("path"))?),
        _ => {
            let mut asked: Asked = params
                .iter()
                .map(|(k, v)| (k.to_string(), v.clone()))
                .collect();
            asked.insert("to".to_string(), window.to.to_string());
            if let Some(from) = window.from {
                asked.insert("from".to_string(), from.to_string());
            }
            sections::answer_in(form, &input, &Fresh, path, &asked)
        }
    }
}

fn without(value: &mut Value, keys: &[&str]) {
    match value {
        Value::Object(fields) => {
            fields.retain(|k, _| !keys.contains(&k.as_str()));
            fields.values_mut().for_each(|v| without(v, keys));
        }
        Value::Array(rows) => rows.iter_mut().for_each(|v| without(v, keys)),
        _ => {}
    }
}

type Differences = BTreeMap<String, String>;

fn compare(x: &Value, y: &Value, at: &str, told: &str, out: &mut Differences) {
    match (x, y) {
        (Value::Object(a), Value::Object(b)) => {
            let names: BTreeSet<&String> = a.keys().chain(b.keys()).collect();
            for k in names {
                let none = Value::Null;
                let (u, v) = (a.get(k).unwrap_or(&none), b.get(k).unwrap_or(&none));
                compare(u, v, &format!("{at}.{k}"), told, out);
            }
        }
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => {
            for (u, v) in a.iter().zip(b) {
                compare(u, v, &format!("{at}[]"), told, out);
            }
        }
        _ if x == y => {}
        _ => {
            out.entry(at.to_string())
                .or_insert_with(|| format!("{x} against {y} ({told})"));
        }
    }
}

fn histories(seeds: Range<u64>) -> impl Iterator<Item = (u64, Pack)> {
    seeds.map(|seed| {
        let commits = match seed {
            0 => 0,
            1 => 1,
            n if n % 2 == 0 => 40,
            _ => 300,
        };
        (seed, Pack::of(seed, commits))
    })
}

fn some_windows(seed: u64, pack: &Pack, many: usize) -> Vec<Window> {
    let mut out = made_up::windows(seed, &pack.made.index, many);
    out.retain(|w| w.from.is_none_or(|f| f <= w.to));
    out
}

const OF_THE_MAINLINE_WHOLE: &[&str] = &[
    "first_seen",
    "last_touched",
    "last",
    "code_age",
    "facts",
    "older_than_year",
];

fn without_what_came_later(path: &str, partial: bool, found: &mut Value) {
    let whole: &[&str] = match path {
        "/api/overview" => &["totals"],
        "/api/outline" => &["first_commit", "last_commit", "commits", "people"],
        _ => &[],
    };
    if let Some(fields) = found.as_object_mut() {
        fields.retain(|k, _| !whole.contains(&k.as_str()));
    }
    if partial {
        without(found, OF_THE_MAINLINE_WHOLE);
    }
}

#[test]
fn nothing_after_the_report_ends_changes_an_answer() {
    let mut differ = Differences::new();
    for (seed, pack) in histories(0..24) {
        let partial = pack.made.mainline.iter().any(|b| b & ON_MAINLINE == 0);
        for (n, window) in some_windows(seed, &pack, 3).into_iter().enumerate() {
            let later = if n % 2 == 0 { 0 } else { 9 * DAY };
            let (longer, ended) = pack.ending(seed, window.to + later);
            if !longer.reads_as(&ended, window) {
                continue;
            }
            for question in questions(seed ^ n as u64, &ended.made.index) {
                if partial && question.0 == "/api/ages" {
                    continue;
                }
                let told = |pack: &Pack| {
                    let mut found =
                        answer(&ToValue(None), pack, window, &question).unwrap_or_default();
                    without_what_came_later(question.0, partial, &mut found);
                    found
                };
                let at = format!("seed {seed}, {window:?}, {question:?}");
                let (longer, ended) = (told(&longer), told(&ended));
                compare(&longer, &ended, question.0, &at, &mut differ);
            }
        }
    }
    assert!(differ.is_empty(), "{differ:#?}");
}

type Fields = &'static [&'static str];

const OF_THE_WINDOW_ALONE: &[(&str, Fields, Fields)] = &[
    ("/api/activity", &[], &[]),
    (
        "/api/overview",
        &[
            "commits",
            "active_days",
            "first_day",
            "days",
            "people",
            "people_months",
            "month_starts",
        ],
        &[],
    ),
    (
        "/api/people",
        &["people", "bots", "bulk_commits", "bus_factor", "months"],
        &[],
    ),
    (
        "/api/person",
        &["days", "longest_streak", "work", "kinds", "roles", "habits"],
        &[],
    ),
    ("/api/map", &["children"], &[]),
    ("/api/file", &["churn", "coupled", "commits"], &[]),
    ("/api/files", &["files", "basis"], &["owner"]),
    (
        "/api/risk",
        &[
            "coupling",
            "coupling_same_folder",
            "groups",
            "coupled_files",
            "folder_coupling",
            "periods",
            "hotspots",
            "folders",
        ],
        &[],
    ),
    (
        "/api/risk/person",
        &["commits", "folders", "hotspots", "files"],
        &[],
    ),
    (
        "/api/landscape",
        &["first_day", "periods", "now", "hills", "river"],
        &[],
    ),
    ("/api/folders", &[], &[]),
    (
        "/api/land",
        &["files", "lines", "commits", "land", "rest"],
        &["person"],
    ),
    (
        "/api/crowd",
        &["window_people", "window_commits", "bands"],
        &[],
    ),
    (
        "/api/days",
        &["commits", "people", "added", "removed", "largest", "months"],
        &[],
    ),
    (
        "/api/yours",
        &["commits", "share", "counts", "folders", "more"],
        &[],
    ),
    (
        "/api/file/facts",
        &["commits", "counts", "fixes", "repo_commits", "repo_fixes"],
        &[],
    ),
    (
        "/api/person/parts",
        &["in_window", "share", "counts", "everybody", "lately"],
        &[],
    ),
];

const OF_ALL_BEFORE: &[&str] = &[
    "year_before",
    "kinds_before",
    "first_time",
    "state",
    "owner_state",
    "active",
    "last_commit",
    "first_seen",
    "last_touched",
    "last",
    "wider",
];

#[test]
fn nothing_before_a_window_starts_changes_what_is_counted_in_it() {
    let mut differ = Differences::new();
    for (seed, pack) in histories(0..24) {
        for (n, window) in some_windows(seed, &pack, 4).into_iter().enumerate() {
            let index = &pack.made.index;
            let Some(from) = window.from else {
                continue;
            };
            let start = index.commits.partition_point(|c| c.time < from);
            let alone = Pack {
                made: cut(&pack.made, start..index.commits.len()),
                arrival: pack.arrival.get(start..).unwrap_or_default().to_vec(),
                releases: Vec::new(),
                release_commits: Vec::new(),
                anchor: pack.anchor,
            };
            if !pack.reads_as(&alone, window) {
                continue;
            }
            for question in questions(seed ^ n as u64, index) {
                let known = OF_THE_WINDOW_ALONE.iter().find(|k| k.0 == question.0);
                let Some((_, fields, left_out)) = known else {
                    continue;
                };
                let told = |pack: &Pack| {
                    let mut found = answer(&ToValue(None), pack, window, &question)?;
                    if let (Some(found), false) = (found.as_object_mut(), fields.is_empty()) {
                        found.retain(|k, _| fields.contains(&k.as_str()));
                    }
                    without(&mut found, OF_ALL_BEFORE);
                    without(&mut found, left_out);
                    Some(found)
                };
                let (Some(all), Some(own)) = (told(&pack), told(&alone)) else {
                    continue;
                };
                let at = format!("seed {seed}, {window:?}, {question:?}");
                compare(&all, &own, question.0, &at, &mut differ);
            }
        }
    }
    assert!(differ.is_empty(), "{differ:#?}");
}

fn asks(seed: u64, path: &str) -> Vec<Ask> {
    let dice = &mut Dice::new(seed ^ 0x33);
    let words = |of: &[&str]| Some(of.iter().map(|w| w.to_string()).collect::<Vec<String>>());
    let mut out = vec![Ask::default()];
    for list in lists::lists_of(path) {
        let sorts = ["-commits", "path", "person.name", "churn", "-lines", "nope"];
        for _ in 0..3 {
            out.push(Ask {
                list: (!dice.one_in(4)).then(|| list.name.to_string()),
                top: (!dice.one_in(3)).then(|| dice.below(9)),
                offset: if dice.one_in(2) { 0 } else { dice.below(12) },
                sort: dice.one_in(2).then(|| dice.pick(&sorts).to_string()),
                prefix: dice
                    .one_in(3)
                    .then(|| dice.pick(&["src/", "a", ""]).to_string()),
                roles: dice
                    .one_in(3)
                    .then(|| dice.pick(&[vec![Role::Test], Role::EVERY.to_vec()]).clone()),
                strengths: if dice.one_in(3) {
                    words(dice.pick(&[&["weak"][..], &["strong", "weak"][..]]))
                } else {
                    None
                },
                facets: BTreeMap::new(),
            });
        }
    }
    out
}

#[test]
fn an_answer_cut_before_it_is_written_is_the_one_cut_in_its_json() {
    let mut differ = Differences::new();
    for (seed, pack) in histories(2..22) {
        let window = Window::all(pack.anchor);
        for question in questions(seed, &pack.made.index) {
            let path = question.0;
            let whole = answer(&ToValue(None), &pack, window, &question);
            for ask in asks(seed, path) {
                let mut want = whole.clone();
                if let Some(want) = &mut want {
                    lists::cut(path, want, &ask, false);
                }
                let form = ToBytes(Some(Cutter::new(path, &ask)));
                let found = answer(&form, &pack, window, &question);
                let read = |bytes: Option<Vec<u8>>| -> Value {
                    let read = |bytes: Vec<u8>| serde_json::from_slice(&bytes).expect("JSON");
                    bytes.map(read).unwrap_or_default()
                };
                let want = want.map(|v| v.to_string().into_bytes());
                let (want, found) = (read(want), read(found));
                let at = format!("seed {seed}, {question:?}, {ask:?}");
                compare(&want, &found, path, &at, &mut differ);
            }
        }
    }
    assert!(differ.is_empty(), "{differ:#?}");
}

#[test]
fn an_answer_is_the_same_whatever_was_asked_before() {
    let mut differ = Differences::new();
    for (seed, mut pack) in histories(0..16) {
        let dice = &mut Dice::new(seed ^ 0x66);
        for (n, window) in some_windows(seed, &pack, 3).into_iter().enumerate() {
            pack.made.options = Options {
                max_changeset_size: *dice.pick(&[2, 5, 50]),
                coupling_support: *dice.pick(&[1, 2, 4]),
                ownership_min_commits: *dice.pick(&[0, 3]),
            };
            let fresh = Pack {
                made: cut(&pack.made, 0..pack.made.index.commits.len()),
                arrival: pack.arrival.clone(),
                releases: Vec::new(),
                release_commits: Vec::new(),
                anchor: pack.anchor,
            };
            for question in questions(seed ^ n as u64, &pack.made.index) {
                let told = |pack: &Pack| {
                    answer(&ToValue(None), pack, window, &question).unwrap_or_default()
                };
                let at = format!("seed {seed}, {window:?}, {question:?}");
                compare(&told(&pack), &told(&fresh), question.0, &at, &mut differ);
            }
        }
    }
    assert!(differ.is_empty(), "{differ:#?}");
}

fn each(seeds: Range<u64>, check: impl Fn(&Analysis<'_>, &Plain<'_>, &str)) {
    for (seed, pack) in histories(seeds) {
        let made = &pack.made;
        for window in some_windows(seed, &pack, 5) {
            let plain = Plain::of(&made.index, &made.mainline, window, made.options);
            check(
                &pack.analysis(window),
                &plain,
                &format!("seed {seed}, {window:?}"),
            );
        }
    }
}

type Spell = (i64, i64);

struct Life {
    authored: Vec<i64>,
    every: Vec<i64>,
}

fn lives(plain: &Plain<'_>) -> BTreeMap<AuthorId, Life> {
    let index = plain.index;
    let mut out: BTreeMap<AuthorId, Life> = BTreeMap::new();
    let mut helped: HashMap<_, Vec<SignatureId>> = HashMap::new();
    for c in &index.co_authors {
        helped.entry(c.commit).or_default().push(c.signature);
    }
    for c in plain.history().filter(|c| !c.is_merge()) {
        let author = plain.person(c);
        let mut with: BTreeSet<AuthorId> = helped
            .get(&c.id)
            .into_iter()
            .flatten()
            .filter_map(|&s| index.authors.person_of(s))
            .filter(|&p| !index.authors.is_bot(p))
            .collect();
        with.extend(author);
        for p in with {
            let life = out.entry(p).or_insert(Life {
                authored: Vec::new(),
                every: Vec::new(),
            });
            life.every.push(c.time);
            if Some(p) == author {
                life.authored.push(c.time);
            }
        }
    }
    out
}

fn spells(times: &[i64]) -> Vec<Spell> {
    let mut out: Vec<Spell> = Vec::new();
    for &t in times {
        match out.last_mut() {
            Some((_, last)) if t <= *last + HALF_YEAR => *last = t,
            _ => out.push((t, t)),
        }
    }
    out
}

#[test]
fn who_came_stayed_and_left_is_what_a_plain_pass_finds() {
    each(0..24, |a, plain, at| {
        let lives = lives(plain);
        let to = plain.window.to;
        let (lasts, kept) = (Lasts::at_end(a), Spells::of(a));
        for id in (0..a.index().authors.len() as u32).map(AuthorId) {
            let life = lives.get(&id);
            let person = !a.index().authors.is_bot(id);
            let authored = life.and_then(|l| l.authored.last().copied());
            if person {
                assert_eq!(lasts.last(id), authored, "{at}, {id:?}");
            }
            let every = life.map(|l| (l.every[0], l.every[l.every.len() - 1]));
            let found = kept.first(id).zip(kept.last(id));
            assert_eq!(found, every, "{at}, {id:?}");
        }
        let cx = api::Context {
            window: "range",
            colours: &HashMap::new(),
            releases: &[],
            lines_counted: true,
            login_of: &HashMap::new(),
            emails: false,
        };
        let flow = over_time::flow(a, &cx, &kept);
        for month in &flow.months {
            let here = |t: i64| plain.window.contains(t) && month.start <= t && t <= month.end;
            let who = |test: &dyn Fn(&[Spell]) -> bool| -> Vec<u32> {
                lives
                    .iter()
                    .filter(|(_, l)| test(&spells(&l.every)))
                    .map(|(p, _)| p.0)
                    .collect()
            };
            let went = |s: &Spell| s.1 + HALF_YEAR + 1;
            assert_eq!(month.joined, who(&|s| here(s[0].0)), "{at}");
            assert_eq!(
                month.returned,
                who(&|s| s.iter().skip(1).any(|s| here(s.0))),
                "{at}"
            );
            assert_eq!(
                month.went_quiet,
                who(&|s| s.iter().any(|s| here(went(s)))),
                "{at}"
            );
            let active = who(&|s| {
                let held = |s: &Spell| s.0 <= month.end && month.end < went(s);
                s.iter().any(held)
            });
            assert_eq!(month.active as usize, active.len(), "{at}");
        }
        assert!(flow.months.last().is_none_or(|m| m.end <= to), "{at}");
    });
}

fn told(plain: &Plain<'_>, step: impl Fn(i64) -> i64) -> BTreeMap<i64, (u32, u32, u32, i64)> {
    let mut known: BTreeSet<AuthorId> = BTreeSet::new();
    let mut out: BTreeMap<i64, (u32, BTreeSet<AuthorId>, u32, i64)> = BTreeMap::new();
    for c in plain.history().filter(|c| !c.is_merge()) {
        let here = out.entry(step(c.time)).or_default();
        here.0 += 1;
        let (added, removed) = plain.lines(c).unwrap_or_default();
        here.3 += added as i64 - removed as i64;
        if let Some(p) = plain.person(c) {
            here.1.insert(p);
            here.2 += u32::from(known.insert(p));
        }
    }
    let mut lines = 0;
    let told = |(at, (commits, people, joined, net)): (i64, (u32, BTreeSet<_>, u32, i64))| {
        lines += net;
        (at, (commits, people.len() as u32, joined, lines))
    };
    out.into_iter().map(told).collect()
}

#[test]
fn quarters_and_months_hold_what_a_plain_pass_counts_in_them() {
    each(0..24, |a, plain, at| {
        let by_quarter = told(plain, quarter_of);
        for q in over_time::quarters(a, true) {
            let quarter = quarter_of(q.start);
            let want = by_quarter.get(&quarter).copied();
            let before = by_quarter.range(..quarter).next_back();
            let lines = want.map_or(before.map_or(0, |b| b.1 .3), |w| w.3);
            let (commits, people, joined, _) = want.unwrap_or_default();
            assert_eq!((q.commits, q.people), (commits, people), "{at}, {q:?}");
            assert_eq!((q.joined, q.lines), (joined, lines), "{at}, {q:?}");
        }
        let clock = i64::from(plain.offset.unwrap_or(0)) * 60;
        let by_month = told(plain, |t| Month::of(t + clock).0);
        let months = story::months(a, true);
        let held: usize = months.iter().filter(|m| m.commits > 0).count();
        assert_eq!(held, by_month.len(), "{at}");
        for m in months {
            let (commits, people, _, _) = by_month
                .get(&Month::of(m.start).0)
                .copied()
                .unwrap_or_default();
            assert_eq!((m.commits, m.people), (commits, people), "{at}, {m:?}");
        }
    });
}

#[test]
fn each_file_belongs_to_whom_a_plain_pass_gives_it() {
    each(0..24, |a, plain, at| {
        let mut made: HashMap<(FileId, bool), BTreeMap<AuthorId, u32>> = HashMap::new();
        for c in plain.history().filter(|c| !c.is_merge()) {
            let Some(person) = plain.person(c) else {
                continue;
            };
            for change in plain.index.changes_of(c) {
                let by = made.entry((change.file, plain.bulk(c))).or_default();
                *by.entry(person).or_default() += 1;
            }
        }
        let owners = MainOwners::of(a);
        for file in (0..plain.index.paths.len() as u32).map(FileId) {
            let by = made.get(&(file, false)).or(made.get(&(file, true)));
            let want = by.map(|by| {
                let ranked = plain::owners(by);
                (ranked[0].0, ranked[0].1, by.values().sum::<u32>())
            });
            let found = owners.get(file).map(|o| (o.author, o.commits, o.of));
            assert_eq!(found, want, "{at}, {file:?}");
        }
    });
}
