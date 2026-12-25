use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use commitscape_core::{
    AuthorId, ChangeKind, CommitFlags, CommitMeta, FileClass, FileId, HeadFile, Index, Month, Oid,
    ParentTable,
};

use crate::blame::{blame_in_threads, spans_at, BlameFile, Gone, Walked, BATCH_BYTES};
use crate::cache::{repo_dir, BlameStore, CacheOptions, Known, Moved};
use crate::commit_at::CommitAt;
use crate::lines::MAX_BYTES;
use crate::ownership::{Flows, History, Ownership, SomeLines, Writer};
use crate::similarity::rename_source;
use crate::source::{BlameSource, BlameThreads, RepoSource};
use crate::threads::of_each;
use crate::trail::Trail;

pub use self::standing::{Standing, Standings};

mod standing;

const ENGINE: u64 = 4;
const FILES_TOGETHER: usize = 256;
const PEOPLE_TOGETHER: usize = 256;
const COMMITS_TOGETHER: usize = 4096;
const MOST_DOUBLED: u32 = 20;

/// Why working out the Ownership stopped: the repository could not be read, a clone without old contents lacks some, or the Ownership could not be kept.
#[derive(Debug, thiserror::Error)]
pub enum OwnError<E: std::error::Error + 'static> {
    #[error(transparent)]
    Source(E),
    #[error("{}", lacking(.0))]
    Missing(Vec<Oid>),
    #[error("could not keep the ownership of lines")]
    Kept(#[source] std::io::Error),
}

fn lacking(blobs: &[Oid]) -> String {
    let each = |id: &Oid| format!("could not fetch file contents {}", id.to_hex());
    blobs.iter().map(each).collect::<Vec<_>>().join("\n")
}

/// What is known of the history behind an Index: what each commit did to each file, and which commits it was made from.
#[derive(Clone, Copy)]
pub struct Past<'a> {
    pub trail: &'a Trail,
    pub parents: &'a ParentTable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Survived {
    Counted {
        lines: u64,
        files: u32,
        oldest: Option<i64>,
    },
    OverBudget {
        files: u32,
    },
}

/// Who owns the lines of a head's files, and everyone's Surviving Lines when all are known.
pub type Counted = (Ownership, Option<Vec<Everyones>>);

/// One person's Surviving Lines, and the same lines by the year they were written.
#[derive(Debug, Clone, PartialEq)]
pub struct Everyones {
    pub person: AuthorId,
    pub survived: Survived,
    pub years: Vec<(i64, u64)>,
}

enum Named {
    One(FileId),
    Many(Vec<FileId>),
}

impl Named {
    fn add(&mut self, file: FileId) {
        match self {
            Named::One(first) => *self = Named::Many(vec![*first, file]),
            Named::Many(files) => files.push(file),
        }
    }

    fn has(&self, file: FileId) -> bool {
        match self {
            Named::One(only) => *only == file,
            Named::Many(files) => files.contains(&file),
        }
    }
}

/// How many of some lines of files at a commit each commit wrote, as blame says when no commit's lines are passed on to the one before it. None when the Index does not hold the commit, or the commit one of the files, or the clone only the newest commits.
pub fn who_wrote<S: RepoSource>(
    source: &S,
    index: &Index,
    options: &CacheOptions,
    past: Past<'_>,
    at: Oid,
    files: &[SomeLines],
) -> Result<Option<HashMap<Oid, u32>>, OwnError<S::Error>> {
    if index.history_truncated {
        return Ok(None);
    }
    let dir = repo_dir(options, &index.repo);
    let wrote = History::of(index, past, dir.as_deref()).wrote(source, at, files)?;
    let id = |commit: u32| index.commits.get(commit as usize).map(|c| c.id);
    let by_id = |wrote: foldhash::HashMap<u32, u32>| {
        let wrote = wrote.into_iter();
        wrote
            .filter_map(|(c, lines)| Some((id(c)?, lines)))
            .collect()
    };
    Ok(wrote.map(by_id))
}

struct Share {
    person: AuthorId,
    file: FileId,
    year: i64,
    oldest: i64,
    lines: u64,
}

struct Seen<'a> {
    by: Vec<u32>,
    at_head: &'a [bool],
    flows: &'a Flows,
    queue: Vec<FileId>,
}

impl Seen<'_> {
    fn follow(&mut self, person: u32, changed: impl Iterator<Item = FileId>) -> u32 {
        let mut files = 0;
        let mut reach = |file: FileId, queue: &mut Vec<FileId>| {
            let slot = self.by.get_mut(file.idx());
            if let Some(slot) = slot.filter(|by| **by != person) {
                *slot = person;
                files += u32::from(self.at_head.get(file.idx()) == Some(&true));
                queue.push(file);
            }
        };
        for file in changed {
            reach(file, &mut self.queue);
        }
        while let Some(file) = self.queue.pop() {
            for &to in self.flows.of_file(file) {
                reach(to, &mut self.queue);
            }
        }
        files
    }
}

pub struct Survival<'i> {
    index: &'i Index,
    head: Oid,
    ignored: Vec<Oid>,
    max_changeset_size: u32,
    pass_through: OnceLock<HashSet<Oid>>,
    known: Known,
    store: Option<BlameStore>,
    deletions: Option<HashMap<FileId, Vec<usize>>>,
    flows: HashMap<usize, Vec<(FileId, FileId)>>,
    paths: Option<HashMap<FileId, Vec<Vec<u8>>>>,
    commit_at: OnceLock<CommitAt>,
    files_at: HashMap<&'i [u8], Named>,
    batch_bytes: usize,
    settings: u64,
    dir: Option<PathBuf>,
    lacked: AtomicU32,
}

impl<'i> Survival<'i> {
    /// Prepares to count Surviving Lines at the Index's head, passing Bulk Commits and `ignored` commits through, with each file's blame kept in the cache directory for that head.
    pub fn new(
        index: &'i Index,
        ignored: &[Oid],
        max_changeset_size: u32,
        options: &CacheOptions,
    ) -> Option<Self> {
        let head = index.head_commit?;
        let store = BlameStore::for_head(
            options,
            &index.repo,
            head,
            settings(max_changeset_size, ignored),
        );
        let known = store.as_ref().map(BlameStore::read).unwrap_or_default();
        Some(Survival {
            index,
            head,
            ignored: ignored.to_vec(),
            max_changeset_size,
            pass_through: OnceLock::new(),
            known,
            store,
            deletions: None,
            flows: HashMap::new(),
            paths: None,
            commit_at: OnceLock::new(),
            files_at: HashMap::new(),
            batch_bytes: BATCH_BYTES,
            settings: settings(max_changeset_size, ignored),
            dir: repo_dir(options, &index.repo),
            lacked: AtomicU32::new(0),
        })
    }

    pub fn head(&self) -> Oid {
        self.head
    }

    fn pass_through(&self) -> &HashSet<Oid> {
        self.pass_through.get_or_init(|| {
            let bulk = |c: &&CommitMeta| {
                let large = c.changes_len > self.max_changeset_size;
                !c.is_merge() && (large || c.flags.contains(CommitFlags::BULK))
            };
            let bulk = self.index.commits.iter().filter(bulk).map(|c| c.id);
            bulk.chain(self.ignored.iter().copied()).collect()
        })
    }

    fn commit_at(&self) -> &CommitAt {
        self.commit_at.get_or_init(|| CommitAt::of(self.index))
    }

    fn name_files(&mut self) {
        if !self.files_at.is_empty() {
            return;
        }
        let index: &'i Index = self.index;
        for (file, path) in index.paths.iter().chain(index.paths.departures()) {
            match self.files_at.get_mut(path) {
                Some(named) => named.add(file),
                None => {
                    self.files_at.insert(path, Named::One(file));
                }
            }
        }
    }

    fn kept(&self) -> Option<PathBuf> {
        self.dir.as_deref().map(|d| d.join("ownership"))
    }

    /// The Ownership kept in the cache from the last count, when there is one.
    pub fn previous(&self) -> Option<Ownership> {
        Ownership::open(&self.kept()?)
    }

    fn author(&self, commit: &Oid) -> Option<(AuthorId, i64)> {
        let c = self.commit_at().get(self.index, commit)?;
        Some((self.index.author_of(c)?, authored(c)))
    }

    /// Counts one person's Surviving Lines over the files at the head they ever changed, or says they are over budget.
    pub fn person<T: BlameThreads>(
        &mut self,
        threads: &T,
        person: AuthorId,
        budget: Duration,
    ) -> Result<Survived, <T::Local as BlameSource>::Error> {
        let source = threads.local();
        let source = &source;
        let deadline = Instant::now()
            .checked_add(budget)
            .unwrap_or_else(Instant::now);
        let Some(files) = self.files_of(source, person, deadline)? else {
            return Ok(Survived::OverBudget { files: 0 });
        };
        let count = files.len() as u32;
        if self.blame(threads, &files, Some(deadline))? == Walked::OutOfTime {
            return Ok(Survived::OverBudget { files: count });
        }
        let theirs: Vec<(u64, i64)> = files
            .iter()
            .filter_map(|f| self.known.files.get(&f.path))
            .flatten()
            .filter(|(_, n)| *n > 0)
            .filter_map(|(commit, n)| match self.author(commit) {
                Some((author, time)) if author == person => Some((u64::from(*n), time)),
                _ => None,
            })
            .collect();
        Ok(Survived::Counted {
            lines: theirs.iter().map(|t| t.0).sum(),
            files: count,
            oldest: theirs.iter().map(|t| t.1).min(),
        })
    }

    fn blame<T: BlameThreads>(
        &mut self,
        threads: &T,
        files: &[BlameFile],
        deadline: Option<Instant>,
    ) -> Result<Walked, <T::Local as BlameSource>::Error> {
        let todo: Vec<BlameFile> = files
            .iter()
            .filter(|f| !self.known.files.contains_key(&f.path))
            .cloned()
            .collect();
        if todo.is_empty() {
            return Ok(Walked::Finished);
        }
        self.name_files();
        let mut known = std::mem::take(&mut self.known);
        let (pass_through, commit_at) = (self.pass_through(), self.commit_at());
        let Survival {
            index,
            head,
            store,
            files_at,
            batch_bytes,
            ..
        } = &*self;
        let index: &Index = index;
        let may_change = |commit: Oid, path: &[u8]| -> bool {
            let Some(c) = commit_at.get(index, &commit) else {
                return true;
            };
            if c.is_merge() || c.flags.contains(CommitFlags::BULK) {
                return true;
            }
            let Some(files) = files_at.get(path) else {
                return true;
            };
            index
                .changes_of(c)
                .iter()
                .any(|change| files.has(change.file))
        };
        let walked = blame_in_threads(
            threads,
            *head,
            &todo,
            pass_through,
            &may_change,
            deadline,
            *batch_bytes,
            &mut |i, blamed| {
                if let Some(file) = todo.get(i) {
                    if let Some(store) = store.as_ref() {
                        let _ = store.append_file(&file.path, &blamed);
                    }
                    known.files.insert(file.path.clone(), blamed);
                }
            },
        );
        self.known = known;
        walked
    }

    /// Blames every file `everyone` counts, as far as `deadline` lets it, which `everyone` goes by in a clone that holds only the newest commits: the Index has the oldest of them made from nothing, and blame follows their lines on to the parents the clone does hold.
    pub fn blame_all<T: BlameThreads>(
        &mut self,
        threads: &T,
        deadline: Option<Instant>,
    ) -> Result<(), <T::Local as BlameSource>::Error> {
        let files = self.head_files().into_iter();
        let files: Vec<BlameFile> = files
            .map(|(h, path)| BlameFile {
                path: path.to_vec(),
                blob: h.blob,
            })
            .collect();
        self.blame(threads, &files, deadline)?;
        Ok(())
    }

    fn by_blame(&self, files: &[(&HeadFile, &[u8])]) -> std::io::Result<Ownership> {
        let mut out = Writer::create(None, None, self.index, self.settings)?;
        let mut whole = true;
        for (h, path) in files {
            let Some(blamed) = self.known.files.get(*path) else {
                whole = false;
                continue;
            };
            let place = |&(commit, lines): &(Oid, u32)| {
                let place = self.commit_at().position(self.index, &commit)?;
                Some((place, lines))
            };
            let runs: Vec<(u32, u32)> = blamed.iter().filter_map(place).collect();
            out.add(path, h.blob, &runs)?;
        }
        out.finish(whole)
    }

    fn head_files(&self) -> Vec<(&'i HeadFile, &'i [u8])> {
        let index = self.index;
        index
            .head
            .iter()
            .filter(|h| h.class == FileClass::Source && h.bytes <= MAX_BYTES as u64)
            .filter_map(|h| Some((h, index.paths.path_name(h.path)?)))
            .collect()
    }

    /// Everyone's Surviving Lines, each person's as `person` counts them, and the Ownership they are counted from: who owns each line of the head's Source files as blame would say, worked out from what each commit did to each file and the hunks the line pass kept, comparing versions only where it kept none. Files whose version is the one at the head of `previous` are carried over from it. Past `deadline` the Ownership keeps what was finished, says it is not complete, and no one is counted. Where the clone holds only the newest commits, lines belong to whom `blame_all` found. Where it lacks old contents, the error names those needed next: asked again once they are there, it goes on and names more at a time.
    pub fn everyone<S: RepoSource>(
        &self,
        source: &S,
        past: Past<'_>,
        previous: Option<Ownership>,
        deadline: Option<Instant>,
    ) -> Result<Counted, OwnError<S::Error>> {
        let files = self.head_files();
        let previous = previous.filter(|p| p.settings == self.settings && p.head.is_some());
        let mut history = History::of(self.index, past, self.dir.as_deref());
        history.ahead <<= self.lacked.load(Ordering::Relaxed).min(MOST_DOUBLED);
        let found = history.find_renames(source, deadline)?;
        let whole = |kept: &Ownership| {
            let same = |f: &(&HeadFile, &[u8])| kept.get(f.1).is_some_and(|o| o.blob == f.0.blob);
            kept.complete
                && kept.head == Some(self.head)
                && kept.len() == files.len()
                && files.iter().all(same)
        };
        let ownership = match previous {
            _ if self.index.history_truncated => self.by_blame(&files).map_err(OwnError::Kept)?,
            Some(kept) if whole(&kept) => kept,
            Some(kept) if !found => kept,
            previous => {
                let pass_through = self.pass_through();
                let passes = |c: u32| {
                    let commit = self.index.commits.get(c as usize);
                    commit.is_some_and(|c| !c.is_merge() && pass_through.contains(&c.id))
                };
                let owned = history.own(
                    source,
                    &files,
                    previous.as_ref(),
                    (self.kept().as_deref(), self.settings),
                    &passes,
                    deadline,
                );
                if matches!(owned, Err(OwnError::Missing(_))) {
                    self.lacked.fetch_add(1, Ordering::Relaxed);
                }
                owned?
            }
        };
        let counted = ownership.complete && found;
        let everyone = counted.then(|| self.count(&files, &ownership, &history.flows()));
        Ok((ownership, everyone))
    }

    fn count(
        &self,
        files: &[(&HeadFile, &[u8])],
        ownership: &Ownership,
        flows: &Flows,
    ) -> Vec<Everyones> {
        let span = tracing::info_span!("everyone");
        let _entered = span.enter();
        let index = self.index;
        let writers = self.each_commit(ownership, |c| Some((index.author_of(c)?, authored(c))));
        let shares = of_each(files.chunks(FILES_TOGETHER).collect(), |files| {
            let mut out: Vec<Share> = Vec::new();
            let mut theirs: Vec<(AuthorId, i64, i64, u32)> = Vec::new();
            for (h, path) in files {
                let Some(owned) = ownership.get(path) else {
                    continue;
                };
                theirs.clear();
                theirs.extend(
                    owned
                        .runs()
                        .filter(|run| run.1 > 0)
                        .filter_map(|(c, lines)| {
                            let &(author, time) = writers.get(c as usize)?.as_ref()?;
                            Some((author, Month::of(time).year(), time, lines))
                        }),
                );
                theirs.sort_unstable();
                let shares = theirs.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1));
                out.extend(shares.filter_map(|share| {
                    let &(person, year, oldest, _) = share.first()?;
                    Some(Share {
                        person,
                        file: h.file,
                        year,
                        oldest,
                        lines: share.iter().map(|s| u64::from(s.3)).sum(),
                    })
                }));
            }
            out
        });
        let mut shares: Vec<Share> = shares.into_iter().flatten().collect();
        shares.sort_unstable_by_key(|s| s.person);

        let mut by_author: Vec<(AuthorId, u32)> = index
            .commits
            .iter()
            .zip(0u32..)
            .filter_map(|(c, i)| Some((index.author_of(c)?, i)))
            .collect();
        by_author.sort_unstable();
        let mut at_head = vec![false; index.paths.len()];
        for (h, _) in files {
            if let Some(slot) = at_head.get_mut(h.file.idx()) {
                *slot = true;
            }
        }
        let people: Vec<&[(AuthorId, u32)]> = by_author.chunk_by(|a, b| a.0 == b.0).collect();
        let counted = of_each(people.chunks(PEOPLE_TOGETHER).collect(), |people| {
            let mut seen = Seen {
                by: vec![u32::MAX; at_head.len()],
                at_head: &at_head,
                flows,
                queue: Vec::new(),
            };
            let one = |(n, theirs): (u32, &&[(AuthorId, u32)])| {
                let person = theirs.first()?.0;
                let commits = theirs
                    .iter()
                    .filter_map(|c| index.commits.get(c.1 as usize));
                let changed = commits.flat_map(|c| index.changes_of(c));
                let files = seen.follow(n, changed.map(|change| change.file));
                let from = shares.partition_point(|s| s.person < person);
                let shares = shares.get(from..).unwrap_or_default().iter();
                let mut years: BTreeMap<i64, u64> = BTreeMap::new();
                let mut oldest: Option<i64> = None;
                for s in shares.take_while(|s| s.person == person) {
                    if seen.by.get(s.file.idx()) == Some(&n) {
                        *years.entry(s.year).or_default() += s.lines;
                        oldest = Some(oldest.map_or(s.oldest, |o| o.min(s.oldest)));
                    }
                }
                Some(Everyones {
                    person,
                    survived: Survived::Counted {
                        lines: years.values().sum(),
                        files,
                        oldest,
                    },
                    years: years.into_iter().collect(),
                })
            };
            (0u32..).zip(people).filter_map(one).collect::<Vec<_>>()
        });
        counted.into_iter().flatten().collect()
    }

    fn each_commit<T: Send>(
        &self,
        ownership: &Ownership,
        say: impl Fn(&CommitMeta) -> Option<T> + Sync,
    ) -> Vec<Option<T>> {
        let (commits, commit_at) = (ownership.commits(), self.commit_at());
        let parts = of_each(commits.chunks(COMMITS_TOGETHER).collect(), |commits| {
            let one = |c| say(commit_at.get(self.index, c)?);
            commits.iter().map(one).collect::<Vec<_>>()
        });
        parts.into_iter().flatten().collect()
    }

    fn closure<S: BlameSource>(
        &mut self,
        source: &S,
        mut seen: HashSet<FileId>,
        deadline: Instant,
    ) -> Result<Option<HashSet<FileId>>, S::Error> {
        let index = self.index;
        self.deletions.get_or_insert_with(|| {
            let mut deletions: HashMap<FileId, Vec<usize>> = HashMap::new();
            for (i, c) in index.commits.iter().enumerate().filter(|c| !c.1.is_merge()) {
                for change in index.changes_of(c) {
                    if change.kind == ChangeKind::Deleted {
                        deletions.entry(change.file).or_default().push(i);
                    }
                }
            }
            deletions
        });
        let mut queue: Vec<FileId> = seen.iter().copied().collect();
        while let Some(file) = queue.pop() {
            let commits = self.deletions.as_ref().and_then(|d| d.get(&file));
            let commits = commits.cloned().unwrap_or_default();
            for commit in commits {
                let Some(flows) = self.flows_at(source, commit, deadline)? else {
                    return Ok(None);
                };
                for (from, to) in flows {
                    if from == file && seen.insert(to) {
                        queue.push(to);
                    }
                }
            }
        }
        Ok(Some(seen))
    }

    fn files_of<S: BlameSource>(
        &mut self,
        source: &S,
        person: AuthorId,
        deadline: Instant,
    ) -> Result<Option<Vec<BlameFile>>, S::Error> {
        let index = self.index;
        let touched: HashSet<FileId> = index
            .commits
            .iter()
            .filter(|c| index.author_of(c) == Some(person))
            .flat_map(|c| index.changes_of(c).iter().map(|ch| ch.file))
            .collect();
        let Some(seen) = self.closure(source, touched, deadline)? else {
            return Ok(None);
        };
        Ok(Some(
            index
                .head
                .iter()
                .filter(|h| {
                    h.class == FileClass::Source
                        && h.bytes <= MAX_BYTES as u64
                        && seen.contains(&h.file)
                })
                .filter_map(|h| {
                    Some(BlameFile {
                        path: index.paths.path_name(h.path)?.to_vec(),
                        blob: h.blob,
                    })
                })
                .collect(),
        ))
    }

    fn flows_at<S: BlameSource>(
        &mut self,
        source: &S,
        at: usize,
        deadline: Instant,
    ) -> Result<Option<Vec<(FileId, FileId)>>, S::Error> {
        if let Some(found) = self.flows.get(&at) {
            return Ok(Some(found.clone()));
        }
        let index = self.index;
        let Some(commit) = index.commits.get(at) else {
            return Ok(Some(Vec::new()));
        };
        let of_kind = |kind: ChangeKind| -> Vec<FileId> {
            index
                .changes_of(commit)
                .iter()
                .filter(|c| c.kind == kind)
                .map(|c| c.file)
                .collect()
        };
        let (gone, born) = (of_kind(ChangeKind::Deleted), of_kind(ChangeKind::Added));
        let moved = if gone.is_empty() || born.is_empty() {
            Vec::new()
        } else if let Some(moved) = self.known.moves.get(&commit.id) {
            moved.clone()
        } else {
            if Instant::now() >= deadline {
                return Ok(None);
            }
            let moved = moves_in(source, commit.id)?;
            if let Some(store) = &self.store {
                let _ = store.append_moves(commit.id, &moved);
            }
            self.known.moves.insert(commit.id, moved.clone());
            moved
        };
        let paths = self.paths.get_or_insert_with(|| {
            let mut paths: HashMap<FileId, Vec<Vec<u8>>> = HashMap::new();
            for (file, path) in index.paths.iter().chain(index.paths.departures()) {
                paths.entry(file).or_default().push(path.to_vec());
            }
            paths
        });
        let file_at = |files: &[FileId], path: &[u8]| {
            files
                .iter()
                .copied()
                .find(|f| paths.get(f).is_some_and(|ps| ps.iter().any(|p| p == path)))
        };
        let found: Vec<(FileId, FileId)> = moved
            .iter()
            .filter_map(|(from, to)| Some((file_at(&gone, from)?, file_at(&born, to)?)))
            .collect();
        self.flows.insert(at, found.clone());
        Ok(Some(found))
    }
}

fn authored(c: &CommitMeta) -> i64 {
    c.time + i64::from(c.author_delta)
}

fn moves_in<S: BlameSource>(source: &S, commit: Oid) -> Result<Moved, S::Error> {
    let parents = source
        .blame_commit(commit)?
        .map(|c| c.parents)
        .unwrap_or_default();
    let [parent] = parents.as_slice() else {
        return Ok(Vec::new());
    };
    let moves = source.blame_moves(commit, *parent)?;
    let Gone {
        deleted,
        mut spans,
        mut sizes,
    } = Gone::new(moves.deleted);
    let mut out = Vec::new();
    for (path, blob) in &moves.added {
        let data = source.blame_blob(*blob)?;
        let target = data.len() as u64;
        let found = rename_source((path, *blob, &data), &deleted, &mut |i| {
            spans_at(source, &deleted, (&mut spans, &mut sizes), i, target)
        })?;
        if let Some((from, _)) = found.and_then(|j| deleted.get(j)) {
            out.push((from.clone(), path.clone()));
        }
    }
    Ok(out)
}

fn settings(max_changeset_size: u32, ignored: &[Oid]) -> u64 {
    let mut ids = ignored.to_vec();
    ids.sort_unstable();
    ids.dedup();
    let mut h = xxhash_rust::xxh3::Xxh3::new();
    h.update(&ENGINE.to_le_bytes());
    h.update(&max_changeset_size.to_le_bytes());
    for id in ids {
        h.update(&id.0);
    }
    h.digest()
}

#[cfg(test)]
mod against_blame;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scripted::{synthetic_oid, ScriptedRepo};
    use crate::source::RawChangeKind::{Added, Deleted, Modified};
    use crate::{index_from_scratch, parent_table};

    const ALICE: (&str, &str) = ("Alice Example", "alice@example.com");
    const BOB: (&str, &str) = ("Bob Example", "bob@example.com");
    const CAROL: (&str, &str) = ("Carol Example", "carol@example.com");
    const MINUTE: Duration = Duration::from_secs(60);

    fn blob(n: u8) -> Oid {
        Oid([
            0xb0, n, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ])
    }

    fn person(index: &Index, name: &str) -> AuthorId {
        index
            .authors
            .iter()
            .find(|(_, a)| a.name == name)
            .map(|(id, _)| id)
            .unwrap()
    }

    fn count(repo: &ScriptedRepo, max: u32, names: &[&str]) -> Vec<u64> {
        let index = index_from_scratch(repo).unwrap();
        let ignored = repo.blame_ignore_revs().unwrap();
        let mut survival = Survival::new(&index, &ignored, max, &CacheOptions::default()).unwrap();
        names
            .iter()
            .map(
                |name| match survival.person(repo, person(&index, name), MINUTE).unwrap() {
                    Survived::Counted { lines, .. } => lines,
                    Survived::OverBudget { .. } => unreachable!(),
                },
            )
            .collect()
    }

    use crate::source::RepoSource;

    fn overwritten_and_renamed() -> ScriptedRepo {
        ScriptedRepo::new()
            .blob(blob(1), "a1\na2\na3\na4\n")
            .blob(blob(2), "a1\nb2\nb3\na4\nb5\n")
            .blob(blob(3), "a1\nb2\nc3\na4\nb5\n")
            .commit(1, ALICE, &[(b"src/a.rs", Added, blob(1))])
            .commit(2, BOB, &[(b"src/a.rs", Modified, blob(2))])
            .commit(
                3,
                CAROL,
                &[
                    (b"src/a.rs", Deleted, blob(2)),
                    (b"lib/a.rs", Added, blob(2)),
                ],
            )
            .commit(4, CAROL, &[(b"lib/a.rs", Modified, blob(3))])
            .head_file(b"lib/a.rs", "a1\nb2\nc3\na4\nb5\n")
    }

    #[test]
    fn blaming_one_file_per_walk_counts_the_same_as_one_walk_for_all() {
        let repo = ScriptedRepo::new()
            .blob(blob(1), "a1\na2\n")
            .blob(blob(2), "x1\nx2\nx3\n")
            .blob(blob(3), "a1\nb2\nb3\n")
            .blob(blob(4), "x1\nc2\nx3\n")
            .commit(
                1,
                ALICE,
                &[(b"src/a.rs", Added, blob(1)), (b"src/x.rs", Added, blob(2))],
            )
            .commit(2, BOB, &[(b"src/a.rs", Modified, blob(3))])
            .commit(3, CAROL, &[(b"src/x.rs", Modified, blob(4))])
            .head_file(b"src/a.rs", "a1\nb2\nb3\n")
            .head_file(b"src/x.rs", "x1\nc2\nx3\n");
        let index = index_from_scratch(&repo).unwrap();
        let ignored = repo.blame_ignore_revs().unwrap();
        let counted = |batch_bytes: usize| -> Vec<u64> {
            let mut survival =
                Survival::new(&index, &ignored, 50, &CacheOptions::default()).unwrap();
            survival.batch_bytes = batch_bytes;
            ["Alice Example", "Bob Example", "Carol Example"]
                .iter()
                .map(|name| {
                    match survival
                        .person(&repo, person(&index, name), MINUTE)
                        .unwrap()
                    {
                        Survived::Counted { lines, .. } => lines,
                        Survived::OverBudget { .. } => unreachable!(),
                    }
                })
                .collect()
        };
        assert_eq!(counted(1), [3, 2, 1]);
        assert_eq!(counted(1), counted(BATCH_BYTES));
    }

    #[test]
    fn lines_belong_to_who_wrote_them_through_overwrites_and_a_rename() {
        let repo = overwritten_and_renamed();
        assert_eq!(
            count(
                &repo,
                50,
                &["Alice Example", "Bob Example", "Carol Example"]
            ),
            [2, 2, 1]
        );
    }

    fn reformatted() -> ScriptedRepo {
        ScriptedRepo::new()
            .blob(blob(1), "x1\nx2\nx3\n")
            .blob(blob(2), "  x1\n  x2\n  x3\n  y4\n")
            .blob(blob(3), "\tx1\n\tz1b\n  x2\n  x3\n  y4\n")
            .blob(blob(4), "b\n")
            .blob(blob(5), "c\n")
            .commit(1, ALICE, &[(b"a.rs", Added, blob(1))])
            .commit(
                2,
                BOB,
                &[
                    (b"a.rs", Modified, blob(2)),
                    (b"b.rs", Added, blob(4)),
                    (b"c.rs", Added, blob(5)),
                ],
            )
            .commit(3, CAROL, &[(b"a.rs", Modified, blob(3))])
            .head_file(b"a.rs", "\tx1\n\tz1b\n  x2\n  x3\n  y4\n")
            .head_file(b"b.rs", "b\n")
            .head_file(b"c.rs", "c\n")
    }

    #[test]
    fn a_bulk_commit_passes_reindented_lines_back_and_keeps_the_lines_it_added() {
        let repo = reformatted();
        assert_eq!(
            count(&repo, 2, &["Alice Example", "Bob Example", "Carol Example"]),
            [2, 3, 2]
        );
        assert_eq!(
            count(
                &repo,
                50,
                &["Alice Example", "Bob Example", "Carol Example"]
            ),
            [0, 5, 2]
        );
    }

    #[test]
    fn an_ignored_commit_passes_back_what_only_changed_in_whitespace_and_keeps_the_rest() {
        let ignored = format!("# tabs\n{}\n\n", &synthetic_oid(3).to_hex()[..8]);
        let repo = reformatted().head_file(b".git-blame-ignore-revs", &ignored);
        assert_eq!(
            count(&repo, 2, &["Alice Example", "Bob Example", "Carol Example"]),
            [3, 3, 1]
        );
    }

    fn merged() -> ScriptedRepo {
        ScriptedRepo::new()
            .blob(blob(1), "m1\nm2\n")
            .blob(blob(2), "m1\nm2\nb3\n")
            .blob(blob(3), "s1\n")
            .commit(1, ALICE, &[(b"m.rs", Added, blob(1))])
            .commit(2, BOB, &[(b"m.rs", Modified, blob(2))])
            .at(1)
            .commit(3, CAROL, &[(b"side.rs", Added, blob(3))])
            .at(2)
            .merge(4, ALICE, 3, &[(b"side.rs", Added, blob(3))])
            .head_file(b"m.rs", "m1\nm2\nb3\n")
            .head_file(b"side.rs", "s1\n")
    }

    #[test]
    fn a_merge_passes_each_file_to_the_parent_it_came_from() {
        let repo = merged();
        assert_eq!(
            count(
                &repo,
                50,
                &["Alice Example", "Bob Example", "Carol Example"]
            ),
            [2, 1, 1]
        );
    }

    fn moved_and_edited() -> ScriptedRepo {
        ScriptedRepo::new()
            .blob(
                blob(1),
                "first line\nsecond line\nthird line\nfourth line\n",
            )
            .blob(
                blob(2),
                "first line\nsecond line\nthird line\nfourth line\nfifth line\n",
            )
            .blob(
                blob(3),
                "first line\nsecond line\nthird line\nchanged line\nfifth line\n",
            )
            .commit(1, ALICE, &[(b"src/old.rs", Added, blob(1))])
            .commit(2, BOB, &[(b"src/old.rs", Modified, blob(2))])
            .commit(
                3,
                CAROL,
                &[
                    (b"src/old.rs", Deleted, blob(2)),
                    (b"lib/new.rs", Added, blob(3)),
                ],
            )
            .head_file(
                b"lib/new.rs",
                "first line\nsecond line\nthird line\nchanged line\nfifth line\n",
            )
    }

    #[test]
    fn a_file_moved_and_edited_keeps_its_lines_and_its_people() {
        let repo = moved_and_edited();
        assert_eq!(
            count(
                &repo,
                50,
                &["Alice Example", "Bob Example", "Carol Example"]
            ),
            [3, 1, 1]
        );
    }

    #[test]
    fn over_budget_is_not_counted_and_files_blamed_once_are_kept_for_the_head() {
        let repo = overwritten_and_renamed();
        let index = index_from_scratch(&repo).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let options = CacheOptions {
            root: Some(dir.path().to_path_buf()),
            key: None,
        };
        let alice = person(&index, "Alice Example");
        let carol = person(&index, "Carol Example");

        let mut cold = Survival::new(&index, &[], 50, &options).unwrap();
        assert_eq!(
            cold.person(&repo, alice, Duration::ZERO).unwrap(),
            Survived::OverBudget { files: 1 }
        );
        assert_eq!(
            cold.person(&repo, alice, MINUTE).unwrap(),
            Survived::Counted {
                lines: 2,
                files: 1,
                oldest: Some(1)
            }
        );

        let mut warm = Survival::new(&index, &[], 50, &options).unwrap();
        assert_eq!(
            warm.person(&repo, carol, Duration::ZERO).unwrap(),
            Survived::Counted {
                lines: 1,
                files: 1,
                oldest: Some(4)
            }
        );

        let mut other = Survival::new(&index, &[], 3, &options).unwrap();
        assert_eq!(
            other.person(&repo, carol, Duration::ZERO).unwrap(),
            Survived::OverBudget { files: 1 }
        );
    }

    #[test]
    fn someone_who_changed_no_file_at_the_head_has_nothing_to_blame() {
        let repo = ScriptedRepo::new()
            .blob(blob(1), "a\n")
            .commit(1, ALICE, &[(b"a.rs", Added, blob(1))])
            .commit(2, BOB, &[(b"notes.md", Added, blob(1))])
            .head_file(b"a.rs", "a\n")
            .head_file(b"notes.md", "a\n");
        let index = index_from_scratch(&repo).unwrap();
        let mut survival = Survival::new(&index, &[], 50, &CacheOptions::default()).unwrap();
        assert_eq!(
            survival
                .person(&repo, person(&index, "Bob Example"), Duration::ZERO)
                .unwrap(),
            Survived::Counted {
                lines: 0,
                files: 0,
                oldest: None
            }
        );
    }

    fn lines_of(o: &Ownership, path: &[u8]) -> Vec<Oid> {
        o.get(path)
            .and_then(|f| o.lines(path, f.blob))
            .unwrap_or_default()
    }

    fn count_all(
        survival: &Survival<'_>,
        repo: &ScriptedRepo,
        previous: Option<Ownership>,
        deadline: Option<Instant>,
    ) -> Counted {
        let trail = Trail::of(repo, None, survival.index).unwrap();
        let parents = parent_table(repo, survival.index).unwrap();
        let past = Past {
            trail: &trail,
            parents: &parents,
        };
        survival.everyone(repo, past, previous, deadline).unwrap()
    }

    fn same_as_blame(repo: &ScriptedRepo, max: u32) -> Ownership {
        let index = index_from_scratch(repo).unwrap();
        let ignored = repo.blame_ignore_revs().unwrap();
        let survival = Survival::new(&index, &ignored, max, &CacheOptions::default()).unwrap();
        let (ownership, everyone) = count_all(&survival, repo, None, None);
        assert!(ownership.complete);
        let everyone = everyone.unwrap();
        let mut oracle = Survival::new(&index, &ignored, max, &CacheOptions::default()).unwrap();
        assert!(!everyone.is_empty());
        for e in everyone {
            assert_eq!(
                oracle.person(repo, e.person, MINUTE).unwrap(),
                e.survived,
                "{:?}",
                e.person
            );
            let Survived::Counted { lines, oldest, .. } = e.survived else {
                continue;
            };
            assert_eq!(e.years.iter().map(|y| y.1).sum::<u64>(), lines);
            assert_eq!(
                e.years.first().map(|y| y.0),
                oldest.map(|t| Month::of(t).year())
            );
        }
        ownership
    }

    #[test]
    fn everyones_lines_from_the_ownership_are_each_persons_lines_from_blame() {
        let ignored = format!("# tabs\n{}\n\n", &synthetic_oid(3).to_hex()[..8]);
        for (repo, max) in [
            (overwritten_and_renamed(), 50),
            (reformatted(), 2),
            (reformatted(), 50),
            (
                reformatted().head_file(b".git-blame-ignore-revs", &ignored),
                2,
            ),
            (merged(), 50),
            (moved_and_edited(), 50),
        ] {
            same_as_blame(&repo, max);
        }
    }

    fn grown(steps: usize) -> ScriptedRepo {
        let texts = [
            "a1\na2\na3\n",
            "a1\nb2\na3\nb4\n",
            "s1\n",
            "a1\nb2\nc3\na3\nb4\n",
            "x1\nx2\n",
            "a1\nb2\nc3\na3\nb4\nd6\n",
            "s1\ns2\n",
            "x1\ny2\n",
        ];
        let mut repo = ScriptedRepo::new();
        for (i, t) in texts.iter().enumerate() {
            repo = repo.blob(blob(i as u8 + 1), t);
        }
        let all: Vec<Box<dyn Fn(ScriptedRepo) -> ScriptedRepo>> = vec![
            Box::new(|r| {
                r.commit(
                    1,
                    ALICE,
                    &[(b"src/a.rs", Added, blob(1)), (b"src/x.rs", Added, blob(5))],
                )
                .head_file(b"src/a.rs", "a1\na2\na3\n")
                .head_file(b"src/x.rs", "x1\nx2\n")
            }),
            Box::new(|r| {
                r.commit(2, BOB, &[(b"src/a.rs", Modified, blob(2))])
                    .head_file(b"src/a.rs", "a1\nb2\na3\nb4\n")
            }),
            Box::new(|r| {
                r.at(1)
                    .commit(3, CAROL, &[(b"src/s.rs", Added, blob(3))])
                    .at(2)
            }),
            Box::new(|r| {
                r.merge(4, ALICE, 3, &[(b"src/s.rs", Added, blob(3))])
                    .head_file(b"src/s.rs", "s1\n")
            }),
            Box::new(|r| {
                r.commit(5, CAROL, &[(b"src/a.rs", Modified, blob(4))])
                    .head_file(b"src/a.rs", "a1\nb2\nc3\na3\nb4\n")
            }),
            Box::new(|r| {
                r.at(5)
                    .commit(6, BOB, &[(b"src/s.rs", Modified, blob(7))])
                    .at(5)
                    .commit(7, ALICE, &[(b"src/a.rs", Modified, blob(6))])
                    .merge(8, CAROL, 6, &[(b"src/s.rs", Modified, blob(7))])
                    .head_file(b"src/a.rs", "a1\nb2\nc3\na3\nb4\nd6\n")
                    .head_file(b"src/s.rs", "s1\ns2\n")
            }),
            Box::new(|r| {
                r.commit(9, CAROL, &[(b"src/x.rs", Modified, blob(8))])
                    .commit(10, BOB, &[(b"src/x.rs", Modified, blob(5))])
            }),
        ];
        all.iter().take(steps).fold(repo, |r, step| step(r))
    }

    #[test]
    fn a_later_head_carries_over_what_did_not_change_and_works_out_the_rest_as_blame_does() {
        let dir = tempfile::tempdir().unwrap();
        let options = CacheOptions {
            root: Some(dir.path().to_path_buf()),
            key: Some("acme/grown".to_string()),
        };
        for steps in [1, 2, 4, 5, 6, 7] {
            let repo = grown(steps);
            let index = index_from_scratch(&repo).unwrap();
            let survival = Survival::new(&index, &[], 50, &options).unwrap();
            let fresh = same_as_blame(&repo, 50);
            let previous = survival.previous();
            assert_eq!(previous.is_some(), steps > 1, "step {steps}");
            let (carried, everyone) = count_all(&survival, &repo, previous, None);
            assert!(carried.complete && everyone.is_some());
            assert_eq!(
                carried.paths().collect::<Vec<_>>(),
                fresh.paths().collect::<Vec<_>>()
            );
            for path in fresh.paths() {
                assert_eq!(
                    lines_of(&carried, path),
                    lines_of(&fresh, path),
                    "step {steps}: {}",
                    String::from_utf8_lossy(path)
                );
            }
        }
    }

    #[test]
    fn ownership_cut_short_keeps_what_it_finished_and_the_next_run_finishes_it() {
        let repo = grown(6);
        let index = index_from_scratch(&repo).unwrap();
        let survival = Survival::new(&index, &[], 50, &CacheOptions::default()).unwrap();
        let (cut, none) = count_all(&survival, &repo, None, Some(Instant::now()));
        assert!(!cut.complete && none.is_none());
        let (ownership, everyone) = count_all(&survival, &repo, Some(cut), None);
        assert!(ownership.complete && everyone.is_some());
        let fresh = same_as_blame(&repo, 50);
        for path in fresh.paths() {
            assert_eq!(lines_of(&ownership, path), lines_of(&fresh, path));
        }
    }
}
