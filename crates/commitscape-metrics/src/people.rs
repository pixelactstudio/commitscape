use std::ops::Range;

use commitscape_core::{AuthorId, FileId, Role};
use rayon::prelude::*;
use serde::Serialize;

use crate::analysis::{top, Analysis, Churn, RANKING_LIMIT};
use crate::facts::{clipped, each_once, Making, Tally, Track, NONE};
use crate::quick::QuickMap;

const BUS_FACTOR_LINE: f64 = 0.8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Owner {
    pub author: AuthorId,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DirectoryOwnership {
    pub dir: Vec<u8>,
    pub commits: u32,
    pub owners: Vec<Owner>,
    pub bus_factor: u32,
    #[serde(skip)]
    pub node: u32,
}

/// A folder one person holds alone: its node in the Tree, who holds it, and the commits counted in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HeldAlone {
    pub node: u32,
    pub person: AuthorId,
    pub commits: u32,
}

impl DirectoryOwnership {
    pub fn label(&self) -> String {
        if self.dir.is_empty() {
            "(root)".to_string()
        } else {
            String::from_utf8_lossy(&self.dir).into_owned()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Ownership {
    pub directory_count: u32,
    pub bus_factor_one: u32,
    pub directories: Vec<DirectoryOwnership>,
}

impl Ownership {
    /// The folders one person holds alone, leaving out those inside a folder the same person holds.
    pub fn held_alone(&self) -> Vec<&DirectoryOwnership> {
        let holder = |d: &DirectoryOwnership| d.owners.first().map(|o| o.author);
        let held = || self.directories.iter().filter(|d| d.bus_factor == 1);
        let holders: QuickMap<&[u8], Option<AuthorId>> =
            held().map(|d| (d.dir.as_slice(), holder(d))).collect();
        held()
            .filter(|d| {
                let own = holder(d);
                !around(&d.dir).any(|outer| holders.get(outer) == Some(&own))
            })
            .collect()
    }
}

fn around(folder: &[u8]) -> impl Iterator<Item = &[u8]> {
    let inside = folder.len().saturating_sub(1);
    (0..inside + 1)
        .take(folder.len())
        .filter(move |&i| i == 0 || folder.get(i - 1) == Some(&b'/'))
        .filter_map(move |i| folder.get(..i))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Contributor {
    pub author: AuthorId,
    pub commits: u32,
    pub co_authored: u32,
    pub active_days: u32,
    pub first: i64,
    pub last: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SuspectedDuplicate {
    pub people: Vec<AuthorId>,
    pub commits: Vec<u32>,
}

impl Analysis<'_> {
    /// Who made the Window's counted commits under each folder of HEAD with enough of them, and its Bus Factor: the folders fewest people hold first, then those with the most commits.
    pub fn ownership(&self) -> Ownership {
        let index = self.index();
        let (track, tree, by_node) = (self.track(), self.tree(), self.by_node());
        let span = self.span();
        let least = self.options().ownership_min_commits.max(1);
        let folders: Vec<u32> = (0..tree.len() as u32)
            .filter(|&n| tree.is_folder(n))
            .collect();
        let mut out: Vec<DirectoryOwnership> = folders
            .par_iter()
            .with_min_len(64)
            .map_init(
                || Tally::new(index.authors.len()),
                |tally, &node| {
                    let touched = by_node.within(node as usize, span);
                    if touched.len() < least as usize {
                        return None;
                    }
                    tally.clear();
                    count(track, touched, tally);
                    (tally.total() >= least).then(|| {
                        let owners = tally.owners();
                        DirectoryOwnership {
                            dir: tree.path(index, node).to_vec(),
                            commits: tally.total(),
                            bus_factor: bus_factor(&owners, tally.total()),
                            owners,
                            node,
                        }
                    })
                },
            )
            .flatten_iter()
            .collect();
        let directory_count = out.len() as u32;
        let bus_factor_one = out.iter().filter(|d| d.bus_factor == 1).count() as u32;
        top(&mut out, |a, b| {
            a.bus_factor
                .cmp(&b.bus_factor)
                .then(b.commits.cmp(&a.commits))
                .then_with(|| crate::text::compare_text(&a.dir, &b.dir))
        });
        Ownership {
            directory_count,
            bus_factor_one,
            directories: out,
        }
    }

    /// The folders the Ownership of a span of commits lists as held alone, as `Ownership::held_alone` finds them, without working out who else made commits in each.
    pub fn held_alone_in(&self, span: &Range<usize>) -> Vec<HeldAlone> {
        let index = self.index();
        let (track, tree, by_node) = (self.track(), self.tree(), self.by_node());
        let least = self.options().ownership_min_commits.max(1);
        let mut out: Vec<HeldAlone> = (0..tree.len() as u32)
            .filter(|&n| tree.is_folder(n))
            .filter_map(|node| {
                let touched = by_node.within(node as usize, span);
                if touched.len() < least as usize {
                    return None;
                }
                let (person, commits) = holder_of(track, touched)?;
                (commits >= least).then_some(HeldAlone {
                    node,
                    person,
                    commits,
                })
            })
            .collect();
        if out.len() > RANKING_LIMIT {
            top(&mut out, |a, b| {
                b.commits.cmp(&a.commits).then_with(|| {
                    crate::text::compare_text(tree.path(index, a.node), tree.path(index, b.node))
                })
            });
        }
        let holders: QuickMap<u32, AuthorId> = out.iter().map(|h| (h.node, h.person)).collect();
        out.retain(|h| {
            !tree
                .up(h.node)
                .skip(1)
                .any(|n| holders.get(&n) == Some(&h.person))
        });
        out
    }

    pub fn contributors(&self) -> Vec<Contributor> {
        self.committers(false)
    }

    /// The Window's non-Merge commits by people (Bots aside), how many people made them, and how many made or co-authored them.
    pub fn activity(&self) -> (u32, u32, u32) {
        let made = self.made();
        (made.commits, made.people, made.everyone)
    }

    pub fn bots(&self) -> Vec<Contributor> {
        self.committers(true)
    }

    fn committers(&self, bots: bool) -> Vec<Contributor> {
        let authors = &self.index().authors;
        let mut out: Vec<Contributor> = (0u32..)
            .zip(&self.made().by)
            .filter(|(_, m)| m.authored + m.helped > 0)
            .map(|(id, m)| Contributor::of(AuthorId(id), m))
            .filter(|c| authors.is_bot(c.author) == bots)
            .collect();
        top(&mut out, |a, b| {
            b.commits.cmp(&a.commits).then(a.author.cmp(&b.author))
        });
        out
    }

    /// The ranked files an author changed in the Window's counted commits, manifests left out, with their commits on each, the most first.
    pub fn work_of(&self, author: AuthorId) -> Vec<Churn> {
        let index = self.index();
        let (track, files, order) = (self.track(), self.files(), self.order());
        let mut commits = vec![0u32; index.paths.len()];
        for &p in self.by_author().within(author.idx(), self.span()) {
            if !track.is_counted(p as usize) {
                continue;
            }
            for change in track.changes(index, p as usize) {
                let f = change.file.idx();
                let ranked = order.rank.get(f).is_some_and(|&r| r != NONE);
                if ranked && files.role_of(change.file) != Role::Dependencies {
                    if let Some(n) = commits.get_mut(f) {
                        *n += 1;
                    }
                }
            }
        }
        self.most(|f| commits.get(f as usize).copied().unwrap_or(0))
    }

    /// The people who changed a file in the Window with their commits on it (Merge and Bulk Commits aside), most first; of a file only Bulk Commits changed up to the Window's end, those who made them.
    pub fn owners_of(&self, file: FileId) -> Vec<Owner> {
        let track = self.track();
        let ever = clipped(self.by_file().of(file.idx()), &self.until());
        let here = clipped(ever, self.span());
        let person = |p: u32| track.who.get(p as usize).and_then(|&w| Track::person(w));
        let counted = |p: u32| track.is_counted(p as usize);
        let mut authors: Vec<AuthorId> = each_once(here)
            .filter(|&p| counted(p))
            .filter_map(person)
            .collect();
        if authors.is_empty() && !ever.iter().any(|&p| counted(p) && person(p).is_some()) {
            authors = each_once(here).filter_map(person).collect();
        }
        authors.sort_unstable();
        let mut owners: Vec<Owner> = Vec::new();
        for author in authors {
            match owners.last_mut() {
                Some(o) if o.author == author => o.commits += 1,
                _ => owners.push(Owner { author, commits: 1 }),
            }
        }
        owners.sort_by(|a, b| b.commits.cmp(&a.commits).then(a.author.cmp(&b.author)));
        owners
    }

    pub fn suspected_duplicates(&self) -> Vec<SuspectedDuplicate> {
        let authors = &self.index().authors;
        let used = authors.used();
        let commits_of = |person: AuthorId| -> u32 {
            authors
                .get(person)
                .map(|a| {
                    a.signatures
                        .iter()
                        .map(|s| used.get(s.idx()).copied().unwrap_or(0))
                        .sum()
                })
                .unwrap_or(0)
        };
        authors
            .suspected_duplicates
            .iter()
            .map(|group| {
                let mut people = group.clone();
                people.sort_by(|a, b| commits_of(*b).cmp(&commits_of(*a)).then(a.cmp(b)));
                let commits = people.iter().map(|p| commits_of(*p)).collect();
                SuspectedDuplicate { people, commits }
            })
            .collect()
    }
}

impl Contributor {
    fn of(author: AuthorId, m: &Making) -> Contributor {
        Contributor {
            author,
            commits: m.authored + m.helped,
            co_authored: m.helped,
            active_days: m.days,
            first: m.first,
            last: m.last,
        }
    }
}

pub(crate) fn count(track: &Track, positions: &[u32], tally: &mut Tally) {
    for p in each_once(positions) {
        if track.is_counted(p as usize) {
            if let Some(person) = track.who.get(p as usize).and_then(|&w| Track::person(w)) {
                tally.add(person);
            }
        }
    }
}

/// Who made enough of the counted commits at some positions to hold them alone, by a vote among them first, and how many there are.
fn holder_of(track: &Track, positions: &[u32]) -> Option<(AuthorId, u32)> {
    let counted = || {
        positions
            .iter()
            .filter(|&&p| track.is_counted(p as usize))
            .filter_map(|&p| track.who.get(p as usize).copied())
    };
    let (mut leader, mut votes, mut total) = (NONE, 0u32, 0u32);
    for who in counted() {
        total += 1;
        if votes == 0 {
            leader = who;
            votes = 1;
        } else if who == leader {
            votes += 1;
        } else {
            votes -= 1;
        }
    }
    if f64::from(votes) <= (2.0 * BUS_FACTOR_LINE - 1.0) * f64::from(total) {
        return None;
    }
    let person = Track::person(leader)?;
    let theirs = counted().filter(|&who| who == leader).count();
    (theirs as f64 > BUS_FACTOR_LINE * f64::from(total)).then_some((person, total))
}

fn bus_factor(owners: &[Owner], total: u32) -> u32 {
    let mut held = 0u32;
    for (i, owner) in owners.iter().enumerate() {
        held += owner.commits;
        if held as f64 > BUS_FACTOR_LINE * total as f64 {
            return i as u32 + 1;
        }
    }
    owners.len() as u32
}
