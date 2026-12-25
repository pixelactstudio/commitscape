use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};

use commitscape_core::{AuthorId, Column, Index, ParentTable};
use commitscape_metrics::{report_offset, Analysis, Mainline, Options, Span};
use rayon::prelude::*;
use serde::Serialize;

use crate::api;
use crate::arrivals::Arrivals;
use crate::lists;
use crate::pack::Pack;
use crate::screens::key;
use crate::sections::{self, Input};

const PROFILES: usize = 30;

const COMMITS: &str = "/api/commits?";

const FILES_WRITTEN: usize = 30;

/// Who the people of an Index are to a reader, worked out once: their GitHub logins and the colours the drawings give the busiest of them.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Known {
    pub logins: Vec<(u32, String)>,
    pub colours: Vec<(u32, u8)>,
}

impl Known {
    /// The logins and colours of an Index's people, the logins from their addresses and the accounts those belong to.
    pub fn of(index: &Index, accounts: &HashMap<String, String>) -> Known {
        let logins = api::logins(index, accounts);
        let mut logins: Vec<(u32, String)> = api::login_of(&logins)
            .into_iter()
            .map(|(id, login)| (id.0, login))
            .collect();
        logins.sort();
        let mut colours: Vec<(u32, u8)> = api::colours(index)
            .into_iter()
            .map(|(id, colour)| (id.0, colour))
            .collect();
        colours.sort();
        Known { logins, colours }
    }

    /// Each person's GitHub login.
    pub fn login_of(&self) -> HashMap<AuthorId, String> {
        self.logins
            .iter()
            .map(|(id, login)| (AuthorId(*id), login.clone()))
            .collect()
    }

    /// Each busiest person's colour.
    pub fn colour_of(&self) -> HashMap<AuthorId, u8> {
        self.colours
            .iter()
            .map(|&(id, colour)| (AuthorId(id), colour))
            .collect()
    }
}

pub struct Report {
    pub name: String,
    pub index: Index,
    pub anchor: i64,
    pub span: Span,
    pub options: Options,
    pub releases: Vec<(String, i64)>,
    pub lines_counted: bool,
    pub accounts: HashMap<String, String>,
    pub known: Option<Known>,
    pub avatars: bool,
    pub commit_link: Option<String>,
    pub emails: bool,
    pub mainline: Column<u8>,
    pub arrival: Arrivals,
    pub release_commits: Vec<(String, String)>,
    pub parents: ParentTable,
    pub extra: BTreeMap<String, serde_json::Value>,
}

pub struct Written {
    pub report: String,
    pub commits: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Summary {
    pub meta: api::Meta,
    pub stats: api::Stats,
    pub people: Vec<SummaryPerson>,
    pub head: Option<String>,
    pub lines_counted: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SummaryPerson {
    pub person_id: u32,
    pub name: String,
    pub login: Option<String>,
    pub commits: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub first: i64,
    pub last: i64,
}

impl From<Pack> for Report {
    fn from(pack: Pack) -> Report {
        Report {
            name: pack.name,
            index: pack.index,
            anchor: pack.anchor,
            span: Span::All,
            options: pack.options,
            releases: pack.releases,
            lines_counted: pack.lines_counted,
            accounts: HashMap::new(),
            known: Some(Known {
                logins: pack.logins,
                colours: pack.colours,
            }),
            avatars: false,
            commit_link: None,
            emails: false,
            mainline: pack.mainline,
            arrival: pack.arrival,
            release_commits: pack.release_commits,
            parents: pack.parents,
            extra: BTreeMap::new(),
        }
    }
}

impl Report {
    /// Its people's logins and colours: the ones it carries, or else worked out from its Index and accounts.
    pub fn people(&self) -> Cow<'_, Known> {
        match &self.known {
            Some(known) => Cow::Borrowed(known),
            None => Cow::Owned(Known::of(&self.index, &self.accounts)),
        }
    }

    /// The Report's meta: its name, Windows, anchor and whether lines were counted.
    pub fn meta(&self) -> api::Meta {
        api::Meta {
            name: self.name.clone(),
            windows: Span::EVERY.iter().map(|w| w.label().to_string()).collect(),
            window: self.opens().label().to_string(),
            anchor: self.anchor,
            history: "complete".to_string(),
            lines: if self.lines_counted { "counted" } else { "off" }.to_string(),
            avatars: self.avatars,
            offset: report_offset(&self.index, Mainline::of(&self.mainline)),
        }
    }

    /// The Window a Report opens on: its own, or the narrowest wider one with a commit when its own holds none.
    fn opens(&self) -> Span {
        Span::EVERY
            .into_iter()
            .skip_while(|&s| s != self.span)
            .find(|s| {
                let window = s.window(self.anchor);
                Analysis::on(&self.index, &self.mainline, window, self.options)
                    .window_commits()
                    .any(|c| !c.is_merge())
            })
            .unwrap_or(self.span)
    }
}

/// The Report's meta, stats and all-history people, worked out by the same code that writes the Report.
pub fn summary(r: &Report) -> Summary {
    let known = r.people();
    let (colours, login_of) = (known.colour_of(), known.login_of());
    let cx = api::Context {
        window: Span::All.label(),
        colours: &colours,
        releases: &r.releases,
        lines_counted: r.lines_counted,
        login_of: &login_of,
        emails: false,
    };
    let ((contributors, lines), stats) = rayon::join(
        || {
            let a = Analysis::on(&r.index, &r.mainline, Span::All.window(r.anchor), r.options);
            rayon::join(|| a.contributors(), || a.lines_by_person())
        },
        || api::Stats::of(&r.index, &r.mainline, r.anchor, r.options, &r.releases),
    );
    Summary {
        meta: r.meta(),
        stats,
        people: contributors
            .into_iter()
            .map(|c| {
                let person = cx.person(&r.index, c.author);
                let changed = lines
                    .binary_search_by_key(&c.author, |(a, _)| *a)
                    .ok()
                    .and_then(|i| lines.get(i))
                    .map(|(_, l)| *l)
                    .unwrap_or_default();
                SummaryPerson {
                    person_id: person.id,
                    name: person.name,
                    login: person.login,
                    commits: c.commits,
                    lines_added: r.lines_counted.then_some(changed.added),
                    lines_removed: r.lines_counted.then_some(changed.removed),
                    first: c.first,
                    last: c.last,
                }
            })
            .collect(),
        head: r.index.head_commit.map(|h| h.to_hex()),
        lines_counted: r.lines_counted,
    }
}

#[derive(Serialize)]
struct Inlined {
    meta: api::Meta,
    data: BTreeMap<String, serde_json::Value>,
    stats: api::Stats,
}

fn value(answer: impl Serialize) -> Option<serde_json::Value> {
    serde_json::to_value(answer).ok()
}

enum Screen {
    Overview,
    Activity,
    People,
    Map(String),
    Person(AuthorId),
}

fn window(
    index: &Index,
    mainline: &[u8],
    span: Span,
    anchor: i64,
    options: Options,
    cx: &api::Context<'_>,
) -> Vec<(String, serde_json::Value)> {
    let a = Analysis::on(index, mainline, span.window(anchor), options);
    let shared = api::Shared::of(&a);
    let w = span.label();
    let folders = shared
        .map
        .nodes
        .iter()
        .find(|n| n.path.is_empty())
        .map(|root| {
            root.children
                .iter()
                .filter_map(|&c| shared.map.nodes.get(c))
                .filter(|n| n.file.is_none())
                .map(|n| n.path.clone())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let mut screens = vec![
        Screen::Overview,
        Screen::Activity,
        Screen::People,
        Screen::Map(String::new()),
    ];
    screens.extend(
        shared
            .contributors
            .iter()
            .take(PROFILES)
            .map(|c| Screen::Person(c.author)),
    );
    screens.extend(folders.into_iter().map(Screen::Map));
    let cx = api::Context { window: w, ..*cx };
    screens
        .into_par_iter()
        .filter_map(|screen| match screen {
            Screen::Overview => Some((
                key("/api/overview", &[("window", w)]),
                value(api::Overview::of(&a, &cx, &shared))?,
            )),
            Screen::Activity => Some((
                key("/api/activity", &[("window", w)]),
                value(api::Activity::of(&a, &cx, &shared))?,
            )),
            Screen::People => Some((
                key("/api/people", &[("window", w)]),
                value(api::People::of(&a, &cx, &shared))?,
            )),
            Screen::Map(path) => {
                let level = api::MapLevel::of(&a, &cx, &shared, &path)?;
                let params: &[(&str, &str)] = if path.is_empty() {
                    &[("window", w)]
                } else {
                    &[("window", w), ("path", &path)]
                };
                Some((key("/api/map", params), value(level)?))
            }
            Screen::Person(id) => {
                let person = api::Person::of(&a, &cx, &shared, id)?;
                let id = id.0.to_string();
                Some((
                    key("/api/person", &[("window", w), ("id", &id)]),
                    value(person)?,
                ))
            }
        })
        .collect()
}

fn files_written(input: &Input<'_>, span: Span) -> Vec<(String, serde_json::Value)> {
    let a = Analysis::on(
        input.index,
        input.mainline,
        span.window(input.anchor),
        input.options,
    );
    let coupling = sections::risk::coupled(&a);
    let cx = input.context(span.label());
    a.churn()
        .into_iter()
        .take(FILES_WRITTEN)
        .filter_map(|c| {
            let path = String::from_utf8_lossy(input.index.paths.path(c.file)?).into_owned();
            let mut file = api::File::of(&a, &cx, &coupling, &path)?;
            sections::releases::fill_released(input, &mut file.commits);
            Some((
                key("/api/file", &[("path", &path), ("window", span.label())]),
                value(file)?,
            ))
        })
        .collect()
}

/// A repository's Report as JSON: every screen's answer for every Window, with the commit list inside.
pub fn data(r: Report) -> String {
    write(r, false).report
}

/// Writes a repository's Report, with its Sections, the File of each Window's 30 most changed files, and the extra ones it carries, every list cut to its default page with its total, and with `commits_apart` its commit list as its own JSON rather than inside the Report.
pub fn write(r: Report, commits_apart: bool) -> Written {
    let known = r.people();
    let (colours, login_of) = (known.colour_of(), known.login_of());
    drop(known);
    let index = &r.index;
    let cx = api::Context {
        window: "all",
        colours: &colours,
        releases: &r.releases,
        lines_counted: r.lines_counted,
        login_of: &login_of,
        emails: r.emails,
    };
    let ((windows, commits), (stats, written)) = rayon::join(
        || {
            rayon::join(
                || {
                    Span::EVERY
                        .par_iter()
                        .flat_map_iter(|&span| {
                            window(index, &r.mainline, span, r.anchor, r.options, &cx)
                        })
                        .collect::<Vec<_>>()
                },
                || {
                    let list = api::CommitList::of(
                        index,
                        &r.mainline,
                        &cx,
                        r.commit_link.as_deref(),
                        r.emails,
                    );
                    serde_json::to_value(&list).unwrap_or_default()
                },
            )
        },
        || {
            rayon::join(
                || api::Stats::of(index, &r.mainline, r.anchor, r.options, &r.releases),
                || {
                    let input = Input::of_report(&r);
                    let mut written = sections::written(&input);
                    written.extend(
                        Span::EVERY
                            .par_iter()
                            .flat_map_iter(|&span| files_written(&input, span))
                            .collect::<Vec<_>>(),
                    );
                    written
                },
            )
        },
    );
    let mut data: BTreeMap<String, serde_json::Value> = windows
        .into_iter()
        .chain(written)
        .map(|(key, value)| {
            let path = key.split_once('?').map_or(key.as_str(), |(p, _)| p);
            let value = lists::written(path, value);
            (key, value)
        })
        .collect();
    let meta = r.meta();
    data.extend(r.extra);
    let commits = if commits_apart {
        Some(commits.to_string())
    } else {
        data.insert(COMMITS.to_string(), commits);
        None
    };
    let inlined = Inlined { meta, data, stats };
    Written {
        report: serde_json::to_string(&inlined).unwrap_or_default(),
        commits,
    }
}
