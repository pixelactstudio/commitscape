use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{AuthorId, FileId, Index};
use commitscape_metrics::facts::{Postings, Tally, Track};
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::spread::spans;
use commitscape_metrics::{Analysis, DirectoryOwnership, Window};
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::{first_few, next_of, ratio, Axis, Knower, LandFile, TopFolders, DAY};
use super::risk::{self, Code, MainOwners, Periods, DEPARTED_SHARE};
use super::{Held, Input};
use crate::api::{Context, PersonRef, Shared};
use crate::presence::Presence;

pub const PATH: &str = "/api/falls";

pub const PARTS_PATH: &str = "/api/person/parts";

pub const PEOPLE: usize = 48;

pub const PARTS: usize = 24;

pub const LOST: usize = 20;

pub const FOLDERS: usize = 40;

pub const LAND_PARTS: usize = 10;

pub const LAND: usize = 48;

pub const LATELY_DAYS: u32 = 28;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Falls {
    pub lines: u64,
    pub nobody: u64,
    pub folders: Vec<FallFolder>,
    pub people: Vec<Fall>,
    pub people_total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FallFolder {
    pub path: String,
    pub lines: u64,
    pub nobody: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Fall {
    pub person: PersonRef,
    pub lines: u64,
    pub files: u32,
    pub share: f64,
    pub nobody_after: f64,
    pub by_folder: Vec<u64>,
    pub parts: Vec<Part>,
    pub parts_total: u32,
    pub lost: Vec<LostFile>,
    pub next: Option<NextMost>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Part {
    pub folder: String,
    pub lines: u64,
    pub held: u64,
    pub files: u32,
    pub commits: u32,
    pub theirs: u32,
    pub share: f64,
    pub next: Option<Knower>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LostFile {
    pub path: String,
    pub lines: u32,
    pub next: Option<Knower>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NextMost {
    pub person: PersonRef,
    pub parts: u32,
    pub lines: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonParts {
    pub window: String,
    pub person: PersonRef,
    pub state: Presence,
    pub first: Option<i64>,
    pub last: Option<i64>,
    pub commits: u32,
    pub in_window: u32,
    pub share: f64,
    pub files: u32,
    pub files_all: u32,
    pub lines: u64,
    pub lines_all: u64,
    pub periods: Periods,
    pub counts: Vec<u32>,
    pub everybody: Vec<u32>,
    pub lately: Lately,
    pub parts: Vec<PartLand>,
    pub parts_total: u32,
    pub next: Option<NextMost>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Lately {
    pub days: u32,
    pub commits: u32,
    pub of: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PartLand {
    pub part: Part,
    pub land: Vec<LandFile>,
    pub land_total: u32,
}

/// Who holds a repository's code files: each file's main owner over the whole history, and which of `code.files` each person holds that way.
pub struct Holding<'i> {
    whole: Analysis<'i>,
    shared: Arc<Shared>,
    code: Arc<Code>,
    main: Arc<MainOwners>,
    held: Arc<HeldBy>,
}

struct HeldBy(Postings);

/// The lines and the files one person holds in each folder, by its node in the Tree.
type InFolders = QuickMap<u32, (u64, u32)>;

fn longest_first(index: &Index, x: &(u32, FileId), y: &(u32, FileId)) -> Ordering {
    let path = |f: FileId| index.paths.path(f);
    y.0.cmp(&x.0).then_with(|| path(x.1).cmp(&path(y.1)))
}

impl<'i> Holding<'i> {
    pub fn of(input: &Input<'i>, held_by: &impl Held) -> Holding<'i> {
        let whole = Analysis::on(
            input.index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let code = Code::of(&whole);
        let main = MainOwners::of(&whole);
        let held = whole.facts().for_span(whole.span(), || {
            HeldBy(Postings::gather(
                input.index.authors.len(),
                spans(code.files.len(), 20_000),
                || (),
                |(), at, given| {
                    let owner = code.files.get(at).and_then(|&(file, _)| main.who(file));
                    given.extend(owner.map(|p| p.0));
                },
            ))
        });
        Holding {
            shared: held_by.shared(&whole),
            whole,
            code,
            main,
            held,
        }
    }

    fn is_active(&self, owner: Option<AuthorId>) -> bool {
        owner.is_some_and(|p| self.shared.lasts.presence(p) == Presence::Active)
    }

    /// The code files a person holds, with their lines.
    fn files_of(&self, id: AuthorId) -> impl Iterator<Item = (u32, FileId)> + '_ {
        let theirs = self.held.0.of(id.idx()).iter();
        theirs
            .filter_map(move |&at| self.code.files.get(at as usize))
            .map(|&(file, loc)| (loc, file))
    }

    fn lines_of(&self, id: AuthorId) -> u64 {
        self.files_of(id).map(|(loc, _)| u64::from(loc)).sum()
    }

    fn in_folders(&self, id: AuthorId) -> InFolders {
        let tree = self.whole.tree();
        let mut out = InFolders::default();
        for (loc, file) in self.files_of(id) {
            for node in tree.folder_of(file).into_iter().flat_map(|f| tree.up(f)) {
                let held = out.entry(node).or_default();
                held.0 += u64::from(loc);
                held.1 += 1;
            }
        }
        out
    }

    fn under(&self, d: &DirectoryOwnership) -> u64 {
        self.code.under.get(d.node as usize).copied().unwrap_or(0)
    }

    /// A person's parts: the areas in which they are the main owner of more than half of the code lines, those that weigh most first.
    fn parts(&self, theirs: &InFolders) -> Vec<&DirectoryOwnership> {
        let listed = self
            .shared
            .ownership(&self.whole)
            .directories
            .iter()
            .filter_map(|d| {
                let (held, _) = theirs.get(&d.node)?;
                let share = *held as f64 / self.under(d).max(1) as f64;
                (share > DEPARTED_SHARE).then_some((d, share))
            })
            .collect();
        let areas = risk::areas(self.whole.tree(), listed, &self.code.under);
        areas.into_iter().map(|(d, _)| d).collect()
    }

    fn part(
        &self,
        cx: &Context<'_>,
        d: &DirectoryOwnership,
        id: AuthorId,
        in_folders: &InFolders,
    ) -> Part {
        let index = self.whole.index();
        let (held, files) = in_folders.get(&d.node).copied().unwrap_or_default();
        let theirs = d
            .owners
            .iter()
            .find(|o| o.author == id)
            .map_or(0, |o| o.commits);
        Part {
            folder: risk::folder_name(&d.dir),
            lines: self.under(d),
            held,
            files,
            commits: d.commits,
            theirs,
            share: ratio(u64::from(theirs), u64::from(d.commits)),
            next: next_of(
                d.owners.iter().map(|o| (o.author, o.commits)),
                index,
                cx,
                &self.shared.lasts,
                id,
            ),
        }
    }
}

/// Of the people each part would go to next, the one who would get the most of them, by lines when tied.
fn next_most<'p>(parts: impl Iterator<Item = &'p Part>) -> Option<NextMost> {
    let mut by: HashMap<u32, NextMost> = HashMap::new();
    for p in parts {
        let Some(next) = &p.next else {
            continue;
        };
        let e = by.entry(next.person.id).or_insert_with(|| NextMost {
            person: next.person.clone(),
            parts: 0,
            lines: 0,
        });
        e.parts += 1;
        e.lines += p.held;
    }
    by.into_values().max_by(|x, y| {
        x.parts
            .cmp(&y.parts)
            .then(x.lines.cmp(&y.lines))
            .then(y.person.id.cmp(&x.person.id))
    })
}

impl Falls {
    /// What falls if a person goes: for each Active person who is the main owner of a code file, those with the most lines first, the lines that would be left without an Active main owner, by Top folder, their parts and their longest files, each with who Active knows it next. `only` asks for one person, Active or not; None when they are no person or a Bot.
    pub fn of(input: &Input<'_>, held: &impl Held, only: Option<AuthorId>) -> Option<Falls> {
        let index = input.index;
        if let Some(id) = only {
            if index.authors.get(id)?.traits.is_bot() {
                return None;
            }
        }
        let cx = input.context("all");
        let h = Holding::of(input, held);
        let tops = TopFolders::of(&h.whole, &HashSet::new());
        let folder_of = |file: FileId| tops.top_of(file).filter(|&g| g < FOLDERS);
        let mut folders: Vec<FallFolder> = tops
            .groups
            .list
            .iter()
            .take(FOLDERS)
            .map(|g| FallFolder {
                path: g.name(),
                lines: 0,
                nobody: 0,
            })
            .collect();
        let mut nobody = 0u64;
        let mut holds = vec![false; index.authors.len()];
        for &(file, loc) in &h.code.files {
            let n = u64::from(loc);
            let owner = h.main.who(file);
            let active = h.is_active(owner);
            if !active {
                nobody += n;
            }
            if let Some(f) = folder_of(file).and_then(|g| folders.get_mut(g)) {
                f.lines += n;
                if !active {
                    f.nobody += n;
                }
            }
            if let Some(slot) = owner.and_then(|p| holds.get_mut(p.idx())) {
                *slot = active;
            }
        }
        let lines = h.code.lines;
        let mut people: Vec<(AuthorId, u64)> = match only {
            Some(id) => vec![(id, h.lines_of(id))],
            None => (0u32..)
                .zip(&holds)
                .filter(|(_, &holds)| holds)
                .map(|(id, _)| (AuthorId(id), h.lines_of(AuthorId(id))))
                .collect(),
        };
        people.sort_unstable_by_key(|&(id, lines)| (std::cmp::Reverse(lines), id));
        let people_total = people.len() as u32;
        people.truncate(PEOPLE);
        let mut changed_by = Tally::new(index.authors.len());
        let people = people
            .into_iter()
            .map(|(id, theirs)| {
                let mut files: Vec<(u32, FileId)> = h.files_of(id).collect();
                let mut by_folder = vec![0u64; folders.len()];
                for &(n, file) in &files {
                    if let Some(slot) = folder_of(file).and_then(|g| by_folder.get_mut(g)) {
                        *slot += u64::from(n);
                    }
                }
                let falls = h.is_active(Some(id));
                let in_folders = h.in_folders(id);
                let parts: Vec<Part> = h
                    .parts(&in_folders)
                    .into_iter()
                    .map(|d| h.part(&cx, d, id, &in_folders))
                    .collect();
                let count = files.len() as u32;
                first_few(&mut files, LOST, |x, y| longest_first(index, x, y));
                Fall {
                    person: cx.person(index, id),
                    lines: theirs,
                    files: count,
                    share: ratio(theirs, lines),
                    nobody_after: ratio(nobody + if falls { theirs } else { 0 }, lines),
                    by_folder,
                    parts_total: parts.len() as u32,
                    next: next_most(parts.iter()),
                    parts: parts.into_iter().take(PARTS).collect(),
                    lost: files
                        .iter()
                        .map(|&(lines, file)| {
                            risk::people_on(&h.whole, file, &mut changed_by);
                            LostFile {
                                path: index.paths.path_lossy(file),
                                lines,
                                next: next_of(
                                    changed_by.iter().map(|o| (o.author, o.commits)),
                                    index,
                                    &cx,
                                    &h.shared.lasts,
                                    id,
                                ),
                            }
                        })
                        .collect(),
                }
            })
            .collect();
        Some(Falls {
            lines,
            nobody,
            folders,
            people,
            people_total,
        })
    }
}

fn land_of(h: &Holding<'_>, a: &Analysis<'_>, dir: &[u8]) -> (Vec<LandFile>, u32) {
    let (index, dirs) = (a.index(), Dirs::of(a));
    let inside = dirs.find(index, dir);
    let mut files: Vec<(u32, FileId)> = inside
        .into_iter()
        .flat_map(|d| dirs.written_in(index, d))
        .map(|f| (f.loc, f.file))
        .collect();
    let total = files.len() as u32;
    first_few(&mut files, LAND, |x, y| longest_first(index, x, y));
    let land = files
        .into_iter()
        .map(|(lines, file)| {
            let owner = h.main.who(file);
            LandFile {
                path: index.paths.path_lossy(file),
                lines,
                commits: a.churn_of(file),
                person: owner.map(|p| p.0),
                state: owner.map(|p| h.shared.lasts.presence(p)),
            }
        })
        .collect();
    (land, total)
}

impl PersonParts {
    /// One person in a repository: when they started and last committed, their commits beside everybody's over the Window and in its last 28 days, how many code files and lines they are the main owner of, and their parts with the files to draw and who knows each next. None for an id that is no person, is a Bot or made no commit.
    pub fn of(
        input: &Input<'_>,
        h: &Holding<'_>,
        a: &Analysis<'_>,
        label: &str,
        id: AuthorId,
    ) -> Option<PersonParts> {
        let index = input.index;
        if index.authors.get(id)?.traits.is_bot() {
            return None;
        }
        let cx = input.context(label);
        let made = h.whole.made().get(id);
        if made.authored == 0 {
            return None;
        }
        let track = a.track();
        let time = |p: &u32| track.time.get(*p as usize).copied();
        let ever = h.whole.by_author().within(id.idx(), h.whole.span());
        let axis = Axis::of(a);
        let by_people = |span: &Range<usize>| -> u32 {
            let makers = track.who.get(span.clone()).unwrap_or_default();
            makers
                .iter()
                .filter(|&&w| Track::person(w).is_some())
                .count() as u32
        };
        let everybody: Vec<u32> = axis.spans().iter().map(by_people).collect();
        let since = a.window().to - i64::from(LATELY_DAYS) * DAY;
        let lately = {
            let from = track.time.partition_point(|&t| t <= since);
            from.clamp(a.span().start, a.span().end)..a.span().end
        };
        let mine = a.by_author().within(id.idx(), a.span());
        let late = a.by_author().within(id.idx(), &lately).len() as u32;
        let late_all = by_people(&lately);
        let whole = by_people(a.span());
        let in_folders = h.in_folders(id);
        let found = h.parts(&in_folders);
        let all: Vec<Part> = found
            .iter()
            .map(|d| h.part(&cx, d, id, &in_folders))
            .collect();
        Some(PersonParts {
            window: label.to_string(),
            person: cx.person(index, id),
            state: h.shared.lasts.presence(id),
            first: ever.first().and_then(time),
            last: Some(made.last_authored),
            commits: made.authored,
            in_window: mine.len() as u32,
            share: ratio(mine.len() as u64, u64::from(whole)),
            files: h.held.0.of(id.idx()).len() as u32,
            files_all: h.code.files.len() as u32,
            lines: h.lines_of(id),
            lines_all: h.code.lines,
            periods: axis.told(),
            counts: axis.count(mine),
            everybody,
            lately: Lately {
                days: LATELY_DAYS,
                commits: late,
                of: late_all,
                share: ratio(u64::from(late), u64::from(late_all)),
            },
            parts_total: all.len() as u32,
            next: next_most(all.iter()),
            parts: all
                .into_iter()
                .zip(&found)
                .take(LAND_PARTS)
                .map(|(part, d)| {
                    let (land, land_total) = land_of(h, a, &d.dir);
                    PartLand {
                        part,
                        land,
                        land_total,
                    }
                })
                .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::Options;

    use super::*;
    use crate::sections::scripted::{self, id_of, Script, ANCHOR, ANN, BOB, CAT, DAN};
    use crate::sections::Fresh;

    fn index() -> Index {
        Script::new()
            .commits(12, 60, ANN, &["core/a.rs"])
            .commits(3, 40, BOB, &["core/a.rs"])
            .commits(1, 30, CAT, &["core/a.rs"])
            .commits(11, 50, BOB, &["web/b.rs"])
            .commits(4, 20, ANN, &["web/b.rs"])
            .commits(10, 900, DAN, &["old/c.rs"])
            .lines("core/a.rs", 50)
            .lines("web/b.rs", 30)
            .lines("old/c.rs", 20)
            .index()
    }

    #[test]
    fn what_a_person_holds_falls_with_who_knows_it_next() {
        let index = index();
        let input = scripted::input(&index, &[]);
        let f = Falls::of(&input, &Fresh, None).unwrap();
        assert_eq!((f.lines, f.nobody, f.people_total), (100, 20, 2));
        let paths: Vec<&str> = f.folders.iter().map(|x| x.path.as_str()).collect();
        assert_eq!(paths, ["core/", "web/", "old/"]);
        assert_eq!(f.folders[2].nobody, 20);
        let ann = &f.people[0];
        assert_eq!(ann.person.name, "Ann");
        assert_eq!(
            (ann.lines, ann.files, ann.share, ann.nobody_after),
            (50, 1, 0.5, 0.7)
        );
        assert_eq!(ann.by_folder, [50, 0, 0]);
        assert_eq!(ann.parts_total, 1);
        let part = &ann.parts[0];
        assert_eq!(part.folder, "core/");
        assert_eq!(
            (part.held, part.commits, part.theirs, part.share),
            (50, 16, 12, 0.75)
        );
        let next = part.next.as_ref().unwrap();
        assert_eq!((next.person.name.as_str(), next.commits), ("Bob", 3));
        assert_eq!(ann.lost[0].path, "core/a.rs");
        assert_eq!(ann.lost[0].next.as_ref().unwrap().person.name, "Bob");
        assert_eq!(ann.next.as_ref().map(|n| n.parts), Some(1));
        assert_eq!(f.people[1].person.name, "Bob");
    }

    #[test]
    fn someone_who_has_gone_can_be_asked_for_and_nothing_more_falls_with_them() {
        let index = index();
        let input = scripted::input(&index, &[]);
        let f = Falls::of(&input, &Fresh, Some(id_of(&index, DAN))).unwrap();
        assert_eq!(f.people.len(), 1);
        assert_eq!((f.people[0].lines, f.people[0].nobody_after), (20, 0.2));
        assert_eq!(f.people[0].parts[0].next, None);
        let cat = Falls::of(&input, &Fresh, Some(id_of(&index, CAT))).unwrap();
        assert_eq!((cat.people[0].files, cat.people[0].parts.len()), (0, 0));
        assert_eq!(Falls::of(&input, &Fresh, Some(AuthorId(99))), None);
    }

    #[test]
    fn one_person_stands_beside_everybody_with_their_parts_as_land() {
        let index = index();
        let input = scripted::input(&index, &[]);
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        let holding = Holding::of(&input, &Fresh);
        let p = PersonParts::of(&input, &holding, &a, "90d", id_of(&index, ANN)).unwrap();
        assert_eq!((p.commits, p.in_window, p.share), (16, 16, 0.516));
        assert_eq!(
            (p.files, p.files_all, p.lines, p.lines_all),
            (1, 3, 50, 100)
        );
        assert_eq!((p.lately.commits, p.lately.of, p.lately.share), (4, 4, 1.0));
        assert_eq!(p.counts.iter().sum::<u32>(), 16);
        assert_eq!(p.everybody.iter().sum::<u32>(), 31);
        assert_eq!((p.parts_total, p.parts[0].land_total), (1, 1));
        let file = &p.parts[0].land[0];
        assert_eq!(
            (file.path.as_str(), file.lines, file.commits),
            ("core/a.rs", 50, 16)
        );
        assert_eq!(file.state, Some(Presence::Active));
        assert_eq!(p.first, Some(ANCHOR - 60 * DAY));
        assert_eq!(p.last, Some(ANCHOR - 17 * DAY));
    }
}
