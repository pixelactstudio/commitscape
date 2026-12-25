use std::sync::Arc;

use commitscape_core::{AuthorId, FileId};
use commitscape_metrics::facts::{Seen, Tally, Track};
use commitscape_metrics::{Analysis, DirectoryOwnership, Window};
use serde::Serialize;

use super::summary::{Code, MainOwners};
use super::{areas, folder_name, hot, people_on, share, Hot};
use crate::api::{self, role_word, Shared};
use crate::lists::{cuts_lists, reads_rows, Lists};
use crate::presence::{Lasts, Presence};

pub const PERSON_PATH: &str = "/api/risk/person";

pub const PEOPLE_WRITTEN: usize = 30;

pub const PEOPLE_PATH: &str = "/api/risk/people";

pub const PEOPLE_ASKED_MAX: usize = 50;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskPerson {
    pub window: String,
    pub person: api::PersonRef,
    pub state: Presence,
    pub last_commit: Option<i64>,
    pub commits: u32,
    pub folders: Vec<PersonFolder>,
    pub hotspots: Vec<PersonHotspot>,
    pub files: Vec<OnlyFile>,
    pub knowledge: PersonKnowledge,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonFolder {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub theirs: u32,
    pub share: f64,
    pub bus_factor: u32,
    pub alone: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonHotspot {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub churn: u32,
    pub complexity: u32,
    pub theirs: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OnlyFile {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonKnowledge {
    pub code_lines: u64,
    pub owned_files: u32,
    pub owned_lines: u64,
    pub owned_share: f64,
    pub without_active_now: u64,
    pub without_active_now_share: f64,
    pub without_active_after: u64,
    pub without_active_after_share: f64,
}

reads_rows! {
    PersonFolder: [folder], [];
    PersonHotspot: [path], [role];
    OnlyFile: [path], [role];
    LeftFolder: [folder], [];
    LeftFile: [path], [role];
}

cuts_lists!(RiskPerson: folders, hotspots, files);
cuts_lists!(RiskPeople: folders, files);

/// What every person's answer in one Window is worked out from: the Hotspots, each code file's main owner over the whole history, the code, and when each person last made a commit.
pub struct Base {
    hot: Arc<Hot>,
    main: Arc<MainOwners>,
    code: Arc<Code>,
    lasts: Lasts,
}

impl Base {
    /// The shared part of every person's answer for the Window `a` is over.
    pub fn of(a: &Analysis<'_>, anchor: i64) -> Base {
        let whole = a.over(Window::all(anchor));
        Base {
            hot: hot(a),
            main: MainOwners::of(&whole),
            code: Code::of(a),
            lasts: Lasts::at_end(&whole),
        }
    }
}

/// The files one person changed in the Window's counted commits, each once, and how many of those commits they made.
fn changed_by(a: &Analysis<'_>, id: AuthorId) -> (Vec<FileId>, u32) {
    let (index, track) = (a.index(), a.track());
    let mut seen = Seen::new(index.paths.len());
    let mut files = Vec::new();
    let mut commits = 0;
    for &p in a.by_author().within(id.idx(), a.span()) {
        if !track.is_counted(p as usize) {
            continue;
        }
        commits += 1;
        let changed = track.changes(index, p as usize).iter().map(|c| c.file);
        files.extend(changed.filter(|f| seen.add(f.0)));
    }
    (files, commits)
}

/// How many of the Window's counted commits changed a file, when one person made all of those people made.
fn only_by(a: &Analysis<'_>, file: FileId, id: AuthorId) -> Option<u32> {
    let track = a.track();
    let mut commits = 0;
    for &p in a.by_file().within(file.idx(), a.span()) {
        let who = track.who.get(p as usize).copied().and_then(Track::person);
        if !track.is_counted(p as usize) || who.is_none() {
            continue;
        }
        if who != Some(id) {
            return None;
        }
        commits += 1;
    }
    (commits > 0).then_some(commits)
}

fn ratio(part: u64, whole: u64) -> f64 {
    if whole == 0 {
        0.0
    } else {
        super::rounded(part as f64 / whole as f64)
    }
}

impl RiskPerson {
    /// If this person left: the areas they lead in the Window's Ownership (one row per area) and, even inside those, the areas they hold alone (Bus Factor 1), the Hotspots whose main owner they are, the files at HEAD only they changed in the Window, and the code lines whose main owner over the whole history they are, with the lines that have no Active main owner now and would have none without them. None for an id that is no person.
    pub fn of(
        a: &Analysis<'_>,
        cx: &api::Context<'_>,
        shared: &Shared,
        base: &Base,
        id: AuthorId,
    ) -> Option<RiskPerson> {
        let index = a.index();
        let author = index.authors.get(id)?;
        if author.traits.is_bot() {
            return None;
        }
        let (tree, source) = (a.tree(), &base.code.source);
        let lines_of = |d: &DirectoryOwnership| source.get(d.node as usize).copied().unwrap_or(0);
        let led: Vec<(&DirectoryOwnership, f64)> = shared
            .ownership(a)
            .directories
            .iter()
            .filter_map(|d| {
                let first = d.owners.first()?;
                (first.author == id)
                    .then(|| (d, f64::from(first.commits) / f64::from(d.commits.max(1))))
            })
            .collect();
        let alone: Vec<(&DirectoryOwnership, f64)> = led
            .iter()
            .filter(|(d, _)| d.bus_factor == 1)
            .copied()
            .collect();
        let mut picked = areas(tree, led, source);
        for (d, s) in areas(tree, alone, source) {
            if !picked.iter().any(|(p, _)| p.node == d.node) {
                picked.push((d, s));
            }
        }
        let weight = |(d, s): &(&DirectoryOwnership, f64)| lines_of(d) as f64 * s;
        picked.sort_by(|x, y| {
            weight(y)
                .total_cmp(&weight(x))
                .then_with(|| x.0.dir.cmp(&y.0.dir))
        });
        let folders: Vec<PersonFolder> = picked
            .into_iter()
            .map(|(d, _)| {
                let theirs = d.owners.first().map_or(0, |o| o.commits);
                PersonFolder {
                    folder: folder_name(&d.dir),
                    lines: lines_of(d),
                    commits: d.commits,
                    theirs,
                    share: share(theirs, d.commits),
                    bus_factor: d.bus_factor,
                    alone: d.bus_factor == 1,
                }
            })
            .collect();
        let (changed, commits) = changed_by(a, id);
        let mut touched = Seen::new(index.paths.len());
        for f in &changed {
            touched.add(f.0);
        }
        let mut tally = Tally::new(index.authors.len());
        let hotspots: Vec<PersonHotspot> = base
            .hot
            .found
            .iter()
            .filter(|h| touched.has(h.file.0))
            .filter_map(|h| {
                people_on(a, h.file, &mut tally);
                let first = tally.most().filter(|o| o.author == id)?;
                Some(PersonHotspot {
                    path: h.path.clone(),
                    role: role_word(h.path.as_bytes()),
                    lines: h.loc,
                    churn: h.churn,
                    complexity: h.complexity,
                    theirs: first.commits,
                    share: share(first.commits, tally.total()),
                })
            })
            .collect();
        let mut files: Vec<OnlyFile> = changed
            .into_iter()
            .filter_map(|file| {
                let row = a.files().head.get(file.idx()).copied()?;
                let h = index.head.get(row as usize)?;
                if !h.class.is_rankable() {
                    return None;
                }
                let commits = only_by(a, file, id)?;
                let path = index.paths.path(file).unwrap_or_default();
                Some(OnlyFile {
                    path: String::from_utf8_lossy(path).into_owned(),
                    role: role_word(path),
                    lines: h.loc,
                    commits,
                })
            })
            .collect();
        files.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then(y.lines.cmp(&x.lines))
                .then_with(|| x.path.cmp(&y.path))
        });
        let state = base.lasts.presence(id);
        let mut k = (0u64, 0u32, 0u64, 0u64, 0u64);
        for &(file, loc) in &base.code.files {
            let loc = u64::from(loc);
            k.0 += loc;
            let owner = base.main.who(file);
            let active = owner.is_some_and(|o| base.lasts.presence(o) == Presence::Active);
            if owner == Some(id) {
                k.1 += 1;
                k.2 += loc;
            }
            if !active {
                k.3 += loc;
            }
            if !active || owner == Some(id) {
                k.4 += loc;
            }
        }
        let (code_lines, owned_files, owned_lines, now, after) = k;
        Some(RiskPerson {
            window: cx.window.to_string(),
            person: cx.person(index, id),
            state,
            last_commit: base.lasts.last(id),
            commits,
            folders,
            hotspots,
            files,
            knowledge: PersonKnowledge {
                code_lines,
                owned_files,
                owned_lines,
                owned_share: ratio(owned_lines, code_lines),
                without_active_now: now,
                without_active_now_share: ratio(now, code_lines),
                without_active_after: after,
                without_active_after_share: ratio(after, code_lines),
            },
            lists: Lists::new(),
        })
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskPeople {
    pub window: String,
    pub people: Vec<api::PersonRef>,
    pub folders: Vec<LeftFolder>,
    pub files: Vec<LeftFile>,
    pub knowledge: PersonKnowledge,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LeftFolder {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub holders: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LeftFile {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub holder: u32,
}

/// The people an `ids` param names: whole numbers split by commas, each once, at most `PEOPLE_ASKED_MAX`.
pub fn ids_of(text: &str) -> Vec<AuthorId> {
    let mut out: Vec<AuthorId> = Vec::new();
    for id in text.split(',').filter_map(|t| t.trim().parse::<u32>().ok()) {
        if !out.contains(&AuthorId(id)) && out.len() < PEOPLE_ASKED_MAX {
            out.push(AuthorId(id));
        }
    }
    out
}

impl RiskPeople {
    /// If these people all left: the Areas of the Window's Ownership whose Active owners are all among them, the code files at HEAD whose main owner over the whole history is one of them and Active now, and the code lines with no Active main owner now and without them. Ids that are no person or a Bot are left out; None when none is left.
    pub fn of(
        a: &Analysis<'_>,
        cx: &api::Context<'_>,
        shared: &Shared,
        base: &Base,
        ids: &[AuthorId],
    ) -> Option<RiskPeople> {
        let index = a.index();
        let set: Vec<AuthorId> = ids
            .iter()
            .copied()
            .filter(|&id| index.authors.get(id).is_some_and(|p| !p.traits.is_bot()))
            .collect();
        if set.is_empty() {
            return None;
        }
        let active = |id: AuthorId| base.lasts.presence(id) == Presence::Active;
        let source = &base.code.source;
        let mut folders: Vec<LeftFolder> = shared
            .ownership(a)
            .directories
            .iter()
            .filter_map(|d| {
                let holders: Vec<AuthorId> = d
                    .owners
                    .iter()
                    .map(|o| o.author)
                    .filter(|&o| active(o))
                    .collect();
                (!holders.is_empty() && holders.iter().all(|h| set.contains(h))).then(|| {
                    LeftFolder {
                        folder: folder_name(&d.dir),
                        lines: source.get(d.node as usize).copied().unwrap_or(0),
                        commits: d.commits,
                        holders: holders.iter().map(|h| h.0).collect(),
                    }
                })
            })
            .collect();
        folders.sort_by(|x, y| {
            y.lines
                .cmp(&x.lines)
                .then(y.commits.cmp(&x.commits))
                .then_with(|| x.folder.cmp(&y.folder))
        });
        let mut files: Vec<LeftFile> = Vec::new();
        let mut k = (0u64, 0u32, 0u64, 0u64, 0u64);
        for &(file, loc) in &base.code.files {
            let lines = u64::from(loc);
            k.0 += lines;
            let owner = base.main.who(file);
            let held = owner.filter(|o| set.contains(o));
            let now = owner.is_some_and(active);
            if held.is_some() {
                k.1 += 1;
                k.2 += lines;
            }
            if !now {
                k.3 += lines;
            }
            if !now || held.is_some() {
                k.4 += lines;
            }
            if let (Some(holder), true) = (held, now) {
                let path = index.paths.path(file).unwrap_or_default();
                files.push(LeftFile {
                    path: String::from_utf8_lossy(path).into_owned(),
                    role: role_word(path),
                    lines: loc,
                    holder: holder.0,
                });
            }
        }
        files.sort_by(|x, y| y.lines.cmp(&x.lines).then_with(|| x.path.cmp(&y.path)));
        let (code_lines, owned_files, owned_lines, now, after) = k;
        Some(RiskPeople {
            window: cx.window.to_string(),
            people: set.iter().map(|&id| cx.person(index, id)).collect(),
            folders,
            files,
            knowledge: PersonKnowledge {
                code_lines,
                owned_files,
                owned_lines,
                owned_share: ratio(owned_lines, code_lines),
                without_active_now: now,
                without_active_now_share: ratio(now, code_lines),
                without_active_after: after,
                without_active_after_share: ratio(after, code_lines),
            },
            lists: Lists::new(),
        })
    }
}
