use std::path::Path;
use std::sync::OnceLock;
use std::time::Instant;

use commitscape_core::{ChangeKind, FileId, HeadFile, Index, Oid, ParentTable, PathId};
use foldhash::{HashMap, HashSet};

use self::ancestry::{tag_of, trace, Ancestry};
use self::owning::{Asked, Lacking, Run, Telling, Told};
use self::related::related;
use crate::blame::within;
use crate::cache::{KeptHunks, RenameStore};
use crate::commit_at::CommitAt;
use crate::hunks::Tag;
use crate::source::{RawChangeKind, RepoSource};
use crate::surviving::{OwnError, Past};
use crate::trail::Steps;

mod ancestry;
mod contents;
mod course;
mod file;
mod owning;
mod related;
mod renames;

pub(crate) use contents::Contents;
pub(crate) use file::Writer;
pub use file::{Owned, Ownership, Runs};

/// What every commit did to every file, and where the files each added came from.
pub(crate) struct History<'a> {
    index: &'a Index,
    parents: &'a ParentTable,
    dir: Option<&'a Path>,
    steps: Steps,
    renames: RenameStore,
}

type Wrote = HashMap<u32, u32>;

/// Files at the head of an Index, with their paths.
pub(crate) type HeadFiles<'a> = [(&'a HeadFile, &'a [u8])];

/// Some lines of a file: how many it has, and runs of those meant, each by its first line, counted from 0, and how many follow on from it.
#[derive(Debug, Clone)]
pub struct SomeLines {
    pub path: Vec<u8>,
    pub lines: u32,
    pub runs: Vec<(u32, u32)>,
}

impl<'a> History<'a> {
    /// Reads what every commit of an Index did, and the renames kept in its cache's folder.
    pub fn of(index: &'a Index, past: Past<'a>, dir: Option<&'a Path>) -> History<'a> {
        let span = tracing::info_span!("history");
        let _entered = span.enter();
        let all: Vec<u32> = (0..index.commits.len() as u32).collect();
        History {
            index,
            parents: past.parents,
            dir,
            steps: past.trail.steps(index, &all),
            renames: RenameStore::in_dir(dir),
        }
    }

    /// Looks for the renames in every commit they are not known of, and keeps them. False when no time was left for some.
    pub fn find_renames<S: RepoSource>(
        &mut self,
        contents: &mut Contents<'_, S>,
        until: Option<Instant>,
    ) -> Result<bool, OwnError<S::Error>> {
        let all: Vec<u32> = (0..self.index.commits.len() as u32).collect();
        loop {
            let until = contents.put_off(until);
            match self.find_renames_in(contents.now(), &all, until) {
                Err(OwnError::Missing(lacks)) => contents.bring(lacks)?,
                found => return found,
            }
        }
    }

    fn find_renames_in<S: RepoSource>(
        &mut self,
        source: &S,
        commits: &[u32],
        until: Option<Instant>,
    ) -> Result<bool, OwnError<S::Error>> {
        let parents = |c: u32| self.parents.of(c as usize);
        renames::find_in(
            source,
            self.index,
            &self.steps,
            &parents,
            commits,
            &mut self.renames,
            until,
        )
    }

    fn looked_in(&self, commit: u32) -> bool {
        let commit = self.index.commits.get(commit as usize);
        commit.is_some_and(|c| self.renames.of(&c.id).is_some())
    }

    fn place(&self, commit: Oid) -> Option<u32> {
        let at = self.index.commits.iter().position(|c| c.id == commit)?;
        u32::try_from(at).ok()
    }

    fn trace(&self, at: u32, before: Option<u32>, only: Option<&[bool]>) -> Ancestry {
        let files = only.map(|only| only.iter().filter(|&&o| o).count());
        let span = tracing::info_span!("trace", files);
        let _entered = span.enter();
        let parents = |c: u32| self.parents.of(c as usize);
        trace(self.index, at, &self.steps, &parents, before, only)
    }

    fn kept_hunks(&self) -> KeptHunks {
        let kept = self.dir.map(|dir| KeptHunks::in_dir(dir, self.index));
        kept.unwrap_or_default()
    }

    /// Works out who owns each line of files at the head, carrying over those whose version is the one at the head of `previous`, and keeps it at `to`. Not complete when there was no time left for some.
    pub fn own<S: RepoSource>(
        &self,
        contents: &mut Contents<'_, S>,
        files: &HeadFiles<'_>,
        previous: Option<&Ownership>,
        (to, settings): (Option<&Path>, u64),
        passes: &(dyn Fn(u32) -> bool + Sync),
        until: Option<Instant>,
    ) -> Result<Ownership, OwnError<S::Error>> {
        let span = tracing::info_span!("own", files = files.len());
        let _entered = span.enter();
        let head = self.index.head_commit.and_then(|id| self.place(id));
        let before = previous.and_then(|p| self.place(p.head?));
        let ancestry = head.map(|head| self.trace(head, before, None));
        let ancestry = ancestry.unwrap_or_default();

        let mut out = Writer::create(to, previous, self.index, settings).map_err(OwnError::Kept)?;
        let mut asked: Vec<Asked> = Vec::new();
        let mut left = Vec::new();
        for &(file, path) in files {
            let held = ancestry.held(file.path);
            let carried = held.is_some()
                && held == ancestry.held_before(file.path)
                && previous
                    .and_then(|p| p.get(path))
                    .is_some_and(|o| o.blob == file.blob);
            if carried && out.carry(path).map_err(OwnError::Kept)? {
                continue;
            }
            match held.or(ancestry.ended(file.path)) {
                Some(version) => {
                    asked.push(Asked {
                        version,
                        lines: vec![(0, file.loc)],
                    });
                    left.push((file, path));
                }
                None => out.add(path, file.blob, &[]).map_err(OwnError::Kept)?,
            }
        }
        let mut kept = Ok(());
        let mut add = |n: usize, runs: Vec<Run>| {
            if let Some((file, path)) = left.get(n).filter(|_| kept.is_ok()) {
                kept = out.add(path, file.blob, &runs);
            }
        };
        let at_before: HashMap<u32, PathId> = ancestry.before().collect();
        let places: OnceLock<Vec<Option<u32>>> = OnceLock::new();
        let known = |version: u32| -> Option<Vec<Run>> {
            let previous = previous?;
            let path = self.index.paths.path_name(*at_before.get(&version)?)?;
            let owned = previous.get(path)?;
            if Tag::of(&owned.blob) != tag_of(&ancestry, &self.steps, version) {
                return None;
            }
            let places = places.get_or_init(|| {
                let at = CommitAt::of(self.index);
                let commits = previous.commits();
                commits.iter().map(|c| at.position(self.index, c)).collect()
            });
            let place = |commit: u32| places.get(commit as usize).copied().flatten();
            let runs = owned.runs();
            runs.map(|(commit, lines)| Some((place(commit)?, lines)))
                .collect()
        };
        let telling = Telling {
            index: self.index,
            parents: self.parents,
            steps: &self.steps,
            ancestry: &ancestry,
            renames: &self.renames,
            kept: &self.kept_hunks(),
            passes,
            known: &known,
            until,
        };
        let told = telling.tell(contents, &asked, &mut add)?;
        kept.map_err(OwnError::Kept)?;
        out.finish(told == Told::All).map_err(OwnError::Kept)
    }

    /// How many of some lines of files at a commit each commit wrote, by its place in the Index. None when the Index does not hold the commit, or the commit one of the files. Follows no more files than those lines may have come through, as long as that is enough to tell.
    pub fn wrote<S: RepoSource>(
        &mut self,
        source: &S,
        at: Oid,
        files: &[SomeLines],
    ) -> Result<Option<HashMap<u32, u32>>, OwnError<S::Error>> {
        let Some(at) = self.place(at) else {
            return Ok(None);
        };
        let names: HashSet<&[u8]> = files.iter().map(|f| f.path.as_slice()).collect();
        let paths = self.index.paths.path_names();
        let paths: HashMap<&[u8], PathId> = paths
            .filter(|(_, name)| names.contains(name))
            .map(|(id, name)| (name, id))
            .collect();
        let paths = files.iter().map(|f| paths.get(f.path.as_slice()).copied());
        let Some(paths) = paths.collect::<Option<Vec<PathId>>>() else {
            return Ok(None);
        };
        let kept = self.kept_hunks();
        let mut wanted = paths.clone();
        let mut some = true;
        loop {
            let only = some.then(|| related(self.index, &self.steps, &self.renames, &wanted));
            let only = only.flatten();
            let wrote = self.wrote_among(source, at, files, &paths, &kept, only.as_deref())?;
            let Some((told, wrote)) = wrote else {
                return Ok(None);
            };
            let Told::Short(Lacking { renames, paths }) = told else {
                return Ok(Some(wrote));
            };
            self.find_renames_in(source, &renames, None)?;
            let before = wanted.len();
            wanted.extend(paths);
            wanted.sort_unstable();
            wanted.dedup();
            some = renames.iter().all(|&c| self.looked_in(c))
                && (wanted.len() > before || !renames.is_empty());
        }
    }

    fn wrote_among<S: RepoSource>(
        &self,
        source: &S,
        at: u32,
        files: &[SomeLines],
        paths: &[PathId],
        kept: &KeptHunks,
        only: Option<&[bool]>,
    ) -> Result<Option<(Told, Wrote)>, OwnError<S::Error>> {
        let ancestry = self.trace(at, None, only);
        let asked = files.iter().zip(paths).map(|(file, &path)| {
            Some(Asked {
                version: ancestry.held(path)?,
                lines: within(&file.runs, file.lines),
            })
        });
        let Some(asked) = asked.collect::<Option<Vec<Asked>>>() else {
            return Ok(None);
        };
        let telling = Telling {
            index: self.index,
            parents: self.parents,
            steps: &self.steps,
            ancestry: &ancestry,
            renames: &self.renames,
            kept,
            passes: &|_| false,
            known: &|_| None,
            until: None,
        };
        let mut wrote = Wrote::default();
        let mut none = |_: &[Oid]| None;
        let mut contents = Contents::of(source, &mut none);
        let told = telling.tell(&mut contents, &asked, &mut |_, runs| {
            for (commit, lines) in runs {
                *wrote.entry(commit).or_default() += lines;
            }
        })?;
        Ok(Some((told, wrote)))
    }

    /// Which files' lines went on in which others: where a commit deleted one and added the other, made from it.
    pub fn flows(&self) -> Flows {
        let mut had: Vec<(PathId, FileId)> = self.index.paths.places().collect();
        had.sort_unstable();
        let mut found: Vec<(FileId, FileId)> = Vec::new();
        for (place, commit) in self.index.commits.iter().enumerate() {
            let came = self.renames.of(&commit.id).unwrap_or_default();
            if came.is_empty() || commit.is_merge() {
                continue;
            }
            let steps = self.steps.of(place).unwrap_or_default();
            let deleted = steps.iter().filter(|s| s.kind() == RawChangeKind::Deleted);
            let deleted: Vec<PathId> = deleted.map(|s| s.path).collect();
            let files = |kind: ChangeKind| {
                let mut first: HashMap<FileId, usize> = HashMap::default();
                for (n, change) in self.index.changes_of(commit).iter().enumerate() {
                    if change.kind == kind {
                        first.entry(change.file).or_insert(n);
                    }
                }
                first
            };
            let (gone, born) = (files(ChangeKind::Deleted), files(ChangeKind::Added));
            let one_at = |path: PathId, files: &HashMap<FileId, usize>| {
                let from = had.partition_point(|h| h.0 < path);
                let had = had.get(from..).unwrap_or_default().iter();
                had.take_while(|h| h.0 == path)
                    .filter_map(|h| Some((*files.get(&h.1)?, h.1)))
                    .min()
                    .map(|(_, file)| file)
            };
            found.extend(came.iter().filter_map(|&(to, from)| {
                let from = one_at(*deleted.get(from as usize)?, &gone)?;
                let to = one_at(steps.get(to as usize)?.path, &born)?;
                Some((from, to))
            }));
        }
        Flows::of(found, self.index.paths.len())
    }
}

/// The files that the lines of each file went on in, one step on.
pub(crate) struct Flows {
    ends: Vec<u32>,
    to: Vec<FileId>,
}

impl Flows {
    fn of(mut found: Vec<(FileId, FileId)>, files: usize) -> Flows {
        found.sort_unstable();
        found.dedup();
        let ends = (0..files)
            .map(|file| found.partition_point(|f| f.0.idx() <= file) as u32)
            .collect();
        Flows {
            ends,
            to: found.into_iter().map(|f| f.1).collect(),
        }
    }

    pub fn of_file(&self, file: FileId) -> &[FileId] {
        let end = |n: usize| self.ends.get(n).map_or(0, |&end| end as usize);
        let from = file.idx().checked_sub(1).map_or(0, end);
        self.to.get(from..end(file.idx())).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::panic, clippy::indexing_slicing)]

    use super::*;
    use crate::source::RawChangeKind::{Added, Deleted, Modified};
    use crate::{index_from_scratch, parent_table, ScriptedRepo, Trail};

    const ADA: (&str, &str) = ("Ada", "ada@example.com");
    const BOB: (&str, &str) = ("Bob", "bob@example.com");

    fn text(name: &str, changed: &[usize]) -> String {
        let line = |n: usize| match changed.contains(&n) {
            true => format!("another {n}\n"),
            false => format!("{name} {n}\n"),
        };
        (0..12).map(line).collect()
    }

    fn merges_that_change_files() -> ScriptedRepo {
        let blob = |n: u8| Oid([n; 20]);
        let others: Vec<String> = (0..8).map(|n| format!("other{n}.rs")).collect();
        let others = others.iter().map(|path| (path.as_bytes(), Added, blob(9)));
        let mut first: Vec<(&[u8], RawChangeKind, Oid)> = others.collect();
        first.push((b"old.rs", Added, blob(1)));
        first.push((b"gone.rs", Added, blob(2)));
        ScriptedRepo::new()
            .blob(blob(1), &text("moved", &[]))
            .blob(blob(2), &text("dropped", &[]))
            .blob(blob(3), &text("moved", &[3]))
            .blob(blob(4), &text("branched", &[]))
            .blob(blob(5), &text("moved", &[3, 7]))
            .blob(blob(6), &text("branched", &[5]))
            .blob(blob(9), &text("other", &[]))
            .commit(1_000, ADA, &first)
            .commit(2_000, ADA, &[(b"other1.rs", Deleted, blob(9))])
            .at(1)
            .commit(
                3_000,
                BOB,
                &[
                    (b"old.rs", Modified, blob(3)),
                    (b"gone.rs", Deleted, blob(2)),
                    (b"branched.rs", Added, blob(4)),
                ],
            )
            .at(2)
            .merge(
                4_000,
                ADA,
                3,
                &[
                    (b"old.rs", Deleted, blob(1)),
                    (b"new.rs", Added, blob(5)),
                    (b"gone.rs", Deleted, blob(2)),
                    (b"branched.rs", Added, blob(6)),
                ],
            )
    }

    #[test]
    fn a_merge_is_asked_for_the_files_its_parents_held_when_few_files_are_followed() {
        let repo = merges_that_change_files();
        let index = index_from_scratch(&repo).unwrap();
        let trail = Trail::of(&repo, None, &index).unwrap();
        let past = Past {
            trail: &trail,
            parents: &parent_table(&repo, &index).unwrap(),
        };
        let mut history = History::of(&index, past, None);
        let mut none = |_: &[Oid]| None;
        let mut contents = Contents::of(&repo, &mut none);
        assert!(history.find_renames(&mut contents, None).unwrap());
        let id = |name: &str| {
            let mut paths = index.paths.path_names();
            paths.find(|p| p.1 == name.as_bytes()).unwrap().0
        };
        let whole = |name: &str| SomeLines {
            path: name.as_bytes().to_vec(),
            lines: 12,
            runs: vec![(0, 12)],
        };
        let place = |n: u32| history.place(repo.commit_id(n)).unwrap();
        let (first, branch, merge) = (place(1), place(3), place(4));
        let among = |history: &History<'_>, name: &str, wanted: &[PathId]| {
            let only = related(&index, &history.steps, &history.renames, wanted).unwrap();
            assert_eq!(only.iter().filter(|&&o| o).count(), wanted.len());
            let (files, kept) = ([whole(name)], KeptHunks::default());
            let paths = [id(name)];
            let wrote = history.wrote_among(&repo, merge, &files, &paths, &kept, Some(&only));
            wrote.unwrap().unwrap()
        };

        let branched = among(&history, "branched.rs", &[id("branched.rs")]);
        let expected = Wrote::from_iter([(branch, 11), (merge, 1)]);
        assert_eq!(branched, (Told::All, expected));

        let lacking = Lacking {
            renames: Vec::new(),
            paths: vec![id("old.rs")],
        };
        let (told, _) = among(&history, "new.rs", &[id("new.rs")]);
        assert_eq!(told, Told::Short(lacking));
        let expected = Wrote::from_iter([(first, 10), (branch, 1), (merge, 1)]);
        let moved = among(&history, "new.rs", &[id("new.rs"), id("old.rs")]);
        assert_eq!(moved, (Told::All, expected.clone()));
        let wrote = history.wrote(&repo, repo.commit_id(4), &[whole("new.rs")]);
        assert_eq!(wrote.unwrap(), Some(expected));
    }
}
