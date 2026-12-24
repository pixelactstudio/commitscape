use std::collections::HashSet;

use commitscape_core::FileId;
use commitscape_metrics::facts::Shape;
use commitscape_metrics::quick::{QuickMap, Seeded};
use commitscape_metrics::{role_of, Analysis, HeldAlone, Role};
use serde::Serialize;

use super::risk::{self, Code, Hotspot, MainOwners, ISLAND_COMMITS};
use crate::api::{Context, PersonRef};
use crate::presence::{Lasts, Presence};

pub const PARTNER_TOGETHER: u32 = 5;

pub const PARTNER_PROBABILITY: f64 = 0.7;

pub const PARTNERS: usize = 5;

pub const TESTS_USUAL: f64 = 0.5;

pub const TESTS_MIN_COMMITS: u32 = 5;

pub const LISTED: usize = 10;

/// Some paths, by their bytes.
pub type Paths<'p> = HashSet<&'p [u8], Seeded>;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Companion {
    pub window: String,
    pub hotspots: Vec<Hotspot>,
    pub missing: Vec<Missing>,
    pub islands: Vec<IslandTouched>,
    pub gone: Vec<GoneTouched>,
    pub gone_files: u32,
    pub tests: TestHabit,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Missing {
    pub changed: String,
    pub partner: String,
    pub together: u32,
    pub commits: u32,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct IslandTouched {
    pub folder: String,
    pub holder: PersonRef,
    pub commits: u32,
    pub files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GoneTouched {
    pub path: String,
    pub owner: PersonRef,
    pub state: Presence,
    pub last_commit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TestHabit {
    pub code_files: u32,
    pub commits: u32,
    pub with_tests: u32,
    pub share: f64,
    pub usual: bool,
    pub changed_tests: bool,
}

fn rounded(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0
}

fn ratio(part: u32, whole: u32) -> f64 {
    if whole == 0 {
        0.0
    } else {
        f64::from(part) / f64::from(whole)
    }
}

fn percent(share: f64) -> String {
    format!("{}%", (share * 100.0).round())
}

fn named(person: &PersonRef) -> String {
    match &person.login {
        Some(login) => format!("@{login}"),
        None => person.name.clone(),
    }
}

/// The files that usually change with the changed ones but are left out, by each changed file's own commits in the Window: a partner in at least 5 of them and 70% of them, still there after the change (`alive`), most likely first, at most five.
pub fn missing(
    a: &Analysis<'_>,
    changed: &Paths<'_>,
    alive: &dyn Fn(&[u8]) -> bool,
) -> Vec<Missing> {
    let index = a.index();
    let mut out = Vec::new();
    for h in &index.head {
        let Some(one) = index.paths.path(h.file).filter(|p| changed.contains(p)) else {
            continue;
        };
        let found = a.changes_with(h.file);
        for p in found.partners {
            let probability = ratio(p.together, found.commits);
            if p.together < PARTNER_TOGETHER || probability < PARTNER_PROBABILITY {
                continue;
            }
            let Some(other) = index.paths.path(p.file) else {
                continue;
            };
            if changed.contains(other) || !alive(other) {
                continue;
            }
            out.push(Missing {
                changed: String::from_utf8_lossy(one).into_owned(),
                partner: String::from_utf8_lossy(other).into_owned(),
                together: p.together,
                commits: found.commits,
                probability: rounded(probability),
            });
        }
    }
    out.sort_by(|x, y| {
        y.probability
            .total_cmp(&x.probability)
            .then(y.together.cmp(&x.together))
            .then_with(|| x.changed.cmp(&y.changed))
            .then_with(|| x.partner.cmp(&y.partner))
    });
    out.truncate(PARTNERS);
    out
}

fn tests_of(a: &Analysis<'_>, changed: &[FileId], changed_tests: bool) -> TestHabit {
    let code: HashSet<FileId> = changed
        .iter()
        .copied()
        .filter(|&f| a.files().role_of(f) == Role::Code)
        .collect();
    let mut touched: Vec<u32> = code
        .iter()
        .flat_map(|f| a.by_file().within(f.idx(), a.span()))
        .copied()
        .filter(|&p| a.track().is_counted(p as usize))
        .collect();
    touched.sort_unstable();
    touched.dedup();
    let marks = &a.shape().marks;
    let tested = |&&p: &&u32| {
        let marks = marks.get(p as usize).copied().unwrap_or(0);
        marks & Shape::mark(Role::Test) != 0
    };
    let commits = touched.len() as u32;
    let with_tests = touched.iter().filter(tested).count() as u32;
    let share = rounded(ratio(with_tests, commits));
    TestHabit {
        code_files: code.len() as u32,
        commits,
        with_tests,
        share,
        usual: commits >= TESTS_MIN_COMMITS && share >= TESTS_USUAL,
        changed_tests,
    }
}

/// The Knowledge Islands of the Window that hold some of the changed files, as `risk::islands` orders them.
fn islands_in(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    changed: &[String],
    lasts: &Lasts,
) -> Vec<IslandTouched> {
    let (index, code) = (a.index(), Code::of(a));
    let lines = |h: &HeldAlone| code.source.get(h.node as usize).copied().unwrap_or(0);
    let mut found: Vec<(u64, IslandTouched)> = a
        .held_alone_in(a.span())
        .iter()
        .filter(|h| h.commits >= ISLAND_COMMITS && lasts.is_active(h.person))
        .filter_map(|h| {
            let folder = risk::folder_name(a.tree().path(index, h.node));
            let inside = changed.iter().filter(|p| p.starts_with(folder.as_str()));
            let files = inside.count() as u32;
            (files > 0).then(|| {
                let island = IslandTouched {
                    folder,
                    holder: cx.person(index, h.person),
                    commits: h.commits,
                    files,
                };
                (lines(h), island)
            })
        })
        .collect();
    found.sort_by(|(x, a), (y, b)| y.cmp(x).then_with(|| a.folder.cmp(&b.folder)));
    found.into_iter().map(|(_, island)| island).collect()
}

impl Companion {
    /// What a change to `changed` (paths) should know from the history up to the Window's end, as `commitscape review` and the hosted pull request insight both say it: the Hotspots in code it touches, the files that usually change with its files but are left out (`alive` says whether a path is still there after the change), the Knowledge Islands it touches (a folder only one Active person works in), the changed files whose main owner is no longer Active, and whether tests usually change with its code files but did not this time.
    pub fn of(
        a: &Analysis<'_>,
        cx: &Context<'_>,
        changed: &[String],
        alive: &dyn Fn(&[u8]) -> bool,
    ) -> Companion {
        let index = a.index();
        let bytes: Paths<'_> = changed.iter().map(|p| p.as_bytes()).collect();
        let live: QuickMap<&[u8], FileId> = index
            .paths
            .path_names()
            .filter(|(_, name)| bytes.contains(name))
            .filter_map(|(id, name)| Some((name, index.paths.live_file(id)?)))
            .collect();
        let ids: Vec<FileId> = changed
            .iter()
            .filter_map(|p| live.get(p.as_bytes()).copied())
            .collect();
        let lasts = Lasts::at_end(a);
        let hotspots = risk::hotspots(a, cx, |h| {
            bytes.contains(h.path.as_bytes()) && a.files().role_of(h.file) == Role::Code
        });
        let owners = MainOwners::of(a);
        let mut gone: Vec<GoneTouched> = ids
            .iter()
            .filter_map(|&f| {
                let owner = owners.who(f)?;
                let state = lasts.presence(owner);
                (state != Presence::Active).then(|| GoneTouched {
                    path: index.paths.path_lossy(f),
                    owner: cx.person(index, owner),
                    state,
                    last_commit: lasts.last(owner),
                })
            })
            .collect();
        gone.sort_by(|x, y| {
            (y.state == Presence::Gone)
                .cmp(&(x.state == Presence::Gone))
                .then_with(|| x.path.cmp(&y.path))
        });
        let gone_files = gone.len() as u32;
        gone.truncate(LISTED);
        let changed_tests = changed.iter().any(|p| role_of(p.as_bytes()) == Role::Test);
        let tests = tests_of(a, &ids, changed_tests);
        let missing = missing(a, &bytes, alive);
        let mut c = Companion {
            window: cx.window.to_string(),
            hotspots,
            missing,
            islands: islands_in(a, cx, changed, &lasts),
            gone,
            gone_files,
            tests,
            notes: Vec::new(),
        };
        c.notes = c.notes_of();
        c
    }

    fn notes_of(&self) -> Vec<String> {
        let mut out = Vec::new();
        for i in &self.islands {
            out.push(format!(
                "`{}` is a Knowledge Island: only {} works there. Ask them to review, and pair someone else with them.",
                i.folder,
                named(&i.holder)
            ));
        }
        if self.gone_files > 0 {
            let first = self.gone.first();
            let who = first.map(|g| named(&g.owner)).unwrap_or_default();
            out.push(if self.gone_files == 1 {
                format!(
                    "`{}` was mostly written by {who}, who is no longer Active: nobody who knows it well is left to review it.",
                    first.map(|g| g.path.as_str()).unwrap_or_default()
                )
            } else {
                format!(
                    "{} changed files were mostly written by people who are no longer Active, such as {who}: nobody who knows them well is left to review them.",
                    self.gone_files
                )
            });
        }
        if self.tests.usual && !self.tests.changed_tests {
            out.push(format!(
                "Tests usually change with these files ({} of {} commits, {}), but none changed this time.",
                self.tests.with_tests,
                self.tests.commits,
                percent(self.tests.share)
            ));
        }
        out
    }
}
