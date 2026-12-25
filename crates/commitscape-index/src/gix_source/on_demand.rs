use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use commitscape_core::Oid;
use foldhash::{HashMap, HashMapExt};

use super::objects::{At, Entry, Inflater, Kind, Packs, Scratch, Stored};
use super::versions::{blob_at, find, text_of, Found};
use super::{with_delta_cache, GixError, GixRepo, OBJECT_CACHE_BYTES};
use crate::differ::{Differ, Version};
use crate::hunks::How;
use crate::source::{Between, Comparing, HeldAt, Versions};
use crate::threads::{on_each, threads};

const ROOM: usize = if cfg!(test) { 1 << 14 } else { 8 << 20 };
const LARGEST: usize = 1 << 29;

/// Runs the parts of some work on several threads, each with what reads the versions it asks for: along the delta chain a version is in as far as the ones read before do not reach, and never whole when git stored it as a delta.
pub(super) fn with_versions(
    source: &GixRepo,
    parts: usize,
    work: Comparing<'_, GixError>,
) -> Result<(), GixError> {
    let packs = source.packs();
    let outside = source.outside()?;
    let (sync, partial) = (&source.sync, source.is_partial());
    let next = AtomicUsize::new(0);
    let stop = AtomicBool::new(false);
    let done = on_each(threads(parts), |_| -> Result<(), GixError> {
        let mut repo = sync.to_thread_local();
        repo.object_cache_size_if_unset(OBJECT_CACHE_BYTES);
        with_delta_cache(&mut repo);
        let mut held = Held {
            packs,
            outside,
            partial,
            repo,
            inflater: Inflater::default(),
            delta: Scratch::default(),
            differ: Differ::default(),
            packed: HashMap::new(),
            apart: HashMap::new(),
            chain: Vec::new(),
        };
        while !stop.load(Ordering::Relaxed) {
            let part = next.fetch_add(1, Ordering::Relaxed);
            if part >= parts {
                break;
            }
            work(part, &mut held).inspect_err(|_| stop.store(true, Ordering::Relaxed))?;
        }
        Ok(())
    });
    done.into_iter().collect()
}

struct Held<'p> {
    packs: &'p Packs,
    outside: &'p [Oid],
    partial: bool,
    repo: gix::Repository,
    inflater: Inflater,
    delta: Scratch,
    differ: Differ,
    packed: HashMap<At, Version>,
    apart: HashMap<Oid, Version>,
    chain: Vec<(At, Entry<'p>)>,
}

enum Read {
    Missing,
    TooLarge,
    Version(Version),
}

impl Held<'_> {
    fn read(&mut self, version: HeldAt<'_>) -> Result<Read, GixError> {
        let found = find(self.packs, self.outside, version.tag);
        let (id, at) = match found.in_a_clone(self.partial) {
            Found::Nothing => return Ok(Read::Missing),
            Found::One(id, at) => (id, at),
            Found::Several => match blob_at(&self.repo, version.commit, version.path)? {
                Some(id) => (id, self.packs.find(&id)),
                None => return Ok(Read::Missing),
            },
        };
        if let Some(version) = at.and_then(|at| self.along_its_chain(at)) {
            return Ok(Read::Version(version));
        }
        if let Some(&version) = self.apart.get(&id) {
            return Ok(Read::Version(version));
        }
        let Some(text) = text_of(&self.repo, id)? else {
            return Ok(Read::Missing);
        };
        if text.len() > LARGEST {
            return Ok(Read::TooLarge);
        }
        let version = self.differ.take(&text);
        self.apart.insert(id, version);
        Ok(Read::Version(version))
    }

    fn along_its_chain(&mut self, at: At) -> Option<Version> {
        self.chain.clear();
        let mut next = at;
        let mut made = loop {
            if let Some(&version) = self.packed.get(&next) {
                break Some(version);
            }
            let entry = self.packs.entry(next).filter(|e| e.size <= LARGEST)?;
            self.chain.push((next, entry));
            match entry.stored {
                Stored::Delta(base) => next = base,
                Stored::Whole(Kind::Blob) => break None,
                Stored::Whole(_) => return None,
            }
        };
        while let Some((at, entry)) = self.chain.pop() {
            let inflater = &mut self.inflater;
            let version = match made {
                None => self
                    .differ
                    .whole(entry.size, |out| inflater.inflate(&entry, out).is_some()),
                Some(base) => {
                    inflater.inflate(&entry, self.delta.room(entry.size))?;
                    self.differ.delta(base, self.delta.held())
                }
            };
            self.packed.insert(at, version?);
            made = version;
        }
        made
    }
}

impl Versions<GixError> for Held<'_> {
    fn compare(
        &mut self,
        before: HeldAt<'_>,
        after: HeldAt<'_>,
        how: How,
    ) -> Result<Between<'_>, GixError> {
        if self.differ.held() > ROOM {
            self.differ.clear();
            self.packed.clear();
            self.apart.clear();
        }
        let mut versions = [Version::default(); 2];
        for (at, slot) in [before, after].into_iter().zip(&mut versions) {
            match self.read(at)? {
                Read::Version(version) => *slot = version,
                Read::Missing => return Ok(Between::Missing),
                Read::TooLarge => return Ok(Between::TooLarge),
            }
        }
        let [before, after] = versions;
        Ok(Between::Hunks(self.differ.compare(before, after, how)))
    }
}
