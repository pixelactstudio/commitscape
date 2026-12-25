use std::cmp::Ordering;
use std::ops::Range;
use std::rc::Rc;

use commitscape_core::{Index, PathId};
use foldhash::HashMap;

use super::course::{Course, NOWHERE};
use crate::hunks::Tag;
use crate::source::RawChangeKind;
use crate::threads::{of_each, sort_on_threads, threads};
use crate::trail::{Place, Step, Steps};

const SUBMODULE: u64 = 1 << 32;
const PAGE_BITS: u32 = 6;
const PAGE: usize = 1 << PAGE_BITS;
const MOST_PARTS: usize = 64;

/// The version of a file that is not followed.
pub(super) const UNTOLD: u32 = u32::MAX;

/// A version of a file: the commit of the Index that made it, which of that commit's steps, and what it was made from, as `Ancestry::made` tells it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Version {
    pub commit: u32,
    pub step: u32,
    made: u32,
}

/// Where the lines of a version may come from. `Moved` and `Merged` are stretches of `Ancestry::gone` and `Ancestry::sources`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Made {
    New,
    From(u32),
    Moved(Stretch),
    Merged(Stretch),
}

/// What one parent of a merge held of a file the merge changed: the version there, or one of the files that parent held and the merge does not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Source {
    Held(u32),
    Moved(Stretch),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Stretch {
    pub from: u32,
    pub to: u32,
}

impl Stretch {
    pub fn range(self) -> Range<usize> {
        self.from as usize..self.to as usize
    }
}

/// Which version of each file every version came from, up to one commit. A version comes after every version it was made from.
#[derive(Debug, Default)]
pub(crate) struct Ancestry {
    /// Whether every file was followed. Where only some were, a merge says of a file none of its parents hold that it may have been made from any, and versions of files not followed are `UNTOLD`.
    pub whole: bool,
    pub versions: Vec<Version>,
    pub sources: Vec<Source>,
    pub gone: Vec<(PathId, u32)>,
    stretches: Vec<Stretch>,
    held: Vec<Option<u32>>,
    held_before: Vec<Option<u32>>,
    ended: HashMap<PathId, u32>,
}

impl Ancestry {
    fn add(&mut self, commit: u32, step: u32, made: Made) -> u32 {
        let made = match made {
            Made::New => 0,
            Made::From(version) => version << 2 | 1,
            Made::Moved(at) => self.keep(at) << 2 | 2,
            Made::Merged(at) => self.keep(at) << 2 | 3,
        };
        self.versions.push(Version { commit, step, made });
        self.versions.len() as u32 - 1
    }

    fn keep(&mut self, at: Stretch) -> u32 {
        if self.stretches.last() != Some(&at) {
            self.stretches.push(at);
        }
        self.stretches.len() as u32 - 1
    }

    /// Where the lines of a version may come from.
    pub fn made(&self, version: &Version) -> Made {
        let which = version.made >> 2;
        let stretch = || self.stretches.get(which as usize).copied();
        match version.made & 3 {
            0 => Made::New,
            1 => Made::From(which),
            2 => stretch().map_or(Made::New, Made::Moved),
            _ => stretch().map_or(Made::New, Made::Merged),
        }
    }

    /// The version of a file the last commit holds.
    pub fn held(&self, path: PathId) -> Option<u32> {
        self.held.get(path.idx()).copied().flatten()
    }

    /// The last version of a file there was before a commit put a submodule in its place.
    pub fn ended(&self, path: PathId) -> Option<u32> {
        self.ended.get(&path).copied()
    }

    /// The version of a file the earlier commit asked about holds.
    pub fn held_before(&self, path: PathId) -> Option<u32> {
        self.held_before.get(path.idx()).copied().flatten()
    }

    /// The versions the earlier commit asked about holds, each with its path.
    pub fn before(&self) -> impl Iterator<Item = (u32, PathId)> + '_ {
        let paths = (0u32..).map(PathId).zip(&self.held_before);
        paths.filter_map(|(path, version)| Some(((*version)?, path)))
    }
}

#[derive(Clone, Default)]
struct Held {
    nodes: Vec<Rc<Node>>,
}

type Page = [u64; PAGE];
type Node = [Rc<Page>; PAGE];

fn begins(tag: Tag) -> u64 {
    let [a, b, c, d, _] = tag.start();
    u64::from(u32::from_be_bytes([a, b, c, d]))
}

fn value(version: u32, tag: Tag) -> u64 {
    begins(tag) << 32 | u64::from(version + 1)
}

fn version_in(value: u64) -> Option<u32> {
    (value as u32).checked_sub(1)
}

fn places(slot: u32) -> (usize, usize, usize) {
    let (slot, low) = (slot as usize, PAGE - 1);
    (slot >> (2 * PAGE_BITS), slot >> PAGE_BITS & low, slot & low)
}

impl Held {
    fn nothing(slots: usize) -> Held {
        let page = Rc::new([0; PAGE]);
        let node: Rc<Node> = Rc::new(std::array::from_fn(|_| Rc::clone(&page)));
        Held {
            nodes: vec![node; slots.div_ceil(PAGE * PAGE)],
        }
    }

    fn page(&self, node: usize, page: usize) -> Option<&Rc<Page>> {
        self.nodes.get(node).and_then(|n| n.get(page))
    }

    fn at(&self, slot: u32) -> u64 {
        let (node, page, within) = places(slot);
        self.page(node, page)
            .and_then(|p| p.get(within))
            .copied()
            .unwrap_or(0)
    }

    fn set(&mut self, slot: u32, value: u64) {
        let (node, page, within) = places(slot);
        if let Some(held) = self
            .nodes
            .get_mut(node)
            .and_then(|n| Rc::make_mut(n).get_mut(page))
            .and_then(|p| Rc::make_mut(p).get_mut(within))
        {
            *held = value;
        }
    }

    fn take(
        &mut self,
        parents: &[Held],
        from: usize,
        slots: Range<u32>,
        same: &dyn Fn(u64, u64) -> bool,
        noted: &mut Vec<(u32, usize)>,
    ) {
        let Some(theirs) = parents.get(from) else {
            return;
        };
        let mut slot = slots.start;
        while slot < slots.end {
            let (node, page, first) = places(slot);
            let node_end = (node as u32 + 1) << (2 * PAGE_BITS);
            let page_end = (slot >> PAGE_BITS << PAGE_BITS) + PAGE as u32;
            match (self.nodes.get(node), theirs.nodes.get(node)) {
                (Some(a), Some(b)) if !Rc::ptr_eq(a, b) => {}
                _ => {
                    slot = node_end;
                    continue;
                }
            }
            let end = page_end.min(slots.end);
            let start = std::mem::replace(&mut slot, page_end);
            let (Some(ours), Some(page_there)) = (self.page(node, page), theirs.page(node, page))
            else {
                continue;
            };
            if Rc::ptr_eq(ours, page_there) {
                continue;
            }
            let mut made: Page = **ours;
            let (mut changed, mut all) = (false, first == 0 && end == page_end);
            let there = page_there.iter().skip(first);
            for ((s, held), &there) in (start..end).zip(made.iter_mut().skip(first)).zip(there) {
                if *held == there {
                    continue;
                }
                let before = || parents.iter().take(from).map(|p| p.at(s));
                let first_like = before().find(|&v| same(v, there)).unwrap_or(there);
                if first_like == 0 || before().any(|v| version_in(v).is_none()) {
                    noted.push((s, from));
                }
                all &= first_like == there;
                changed |= first_like != *held;
                *held = first_like;
            }
            if changed {
                let made = if all {
                    Rc::clone(page_there)
                } else {
                    Rc::new(made)
                };
                if let Some(place) = self
                    .nodes
                    .get_mut(node)
                    .and_then(|n| Rc::make_mut(n).get_mut(page))
                {
                    *place = made;
                }
            }
        }
    }

    fn lacks(&self, other: &Held) -> Vec<(u32, u64)> {
        let mut out = Vec::new();
        for (n, (ours, theirs)) in self.nodes.iter().zip(&other.nodes).enumerate() {
            if Rc::ptr_eq(ours, theirs) {
                continue;
            }
            for (p, (ours, theirs)) in ours.iter().zip(theirs.iter()).enumerate() {
                if Rc::ptr_eq(ours, theirs) {
                    continue;
                }
                let first = (n * PAGE + p) * PAGE;
                for (s, (&ours, &theirs)) in ours.iter().zip(theirs.iter()).enumerate() {
                    if ours == 0 && version_in(theirs).is_some() {
                        out.push(((first + s) as u32, theirs));
                    }
                }
            }
        }
        out
    }
}

/// How git lists paths: the files of a folder before the folders in it.
pub(super) fn as_listed(a: &[u8], b: &[u8]) -> Ordering {
    let alike = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let folder = a
        .get(..alike)
        .and_then(|s| s.iter().rposition(|&c| c == b'/'))
        .map_or(0, |i| i + 1);
    let (a, b) = (
        a.get(folder..).unwrap_or_default(),
        b.get(folder..).unwrap_or_default(),
    );
    a.contains(&b'/').cmp(&b.contains(&b'/')).then(a.cmp(b))
}

fn base(path: &[u8]) -> &[u8] {
    path.rsplit(|&b| b == b'/').next().unwrap_or(path)
}

struct Went {
    files: Vec<(PathId, u64)>,
    like: Vec<(u64, u32)>,
    at: Option<Stretch>,
}

impl Went {
    fn of(files: Vec<(PathId, u64)>) -> Went {
        let like = files.iter().zip(0u32..).map(|(f, i)| (f.1 >> 32, i));
        let mut like: Vec<(u64, u32)> = like.collect();
        like.sort_unstable();
        Went {
            files,
            like,
            at: None,
        }
    }
}

struct Following<'a> {
    index: &'a Index,
    steps: &'a Steps,
    by_slot: Vec<PathId>,
    slots: Vec<u32>,
    named: Vec<Vec<Range<u32>>>,
    out: Ancestry,
}

impl<'a> Following<'a> {
    fn new(index: &'a Index, steps: &'a Steps, only: Option<&[bool]>) -> Following<'a> {
        let count = index.paths.path_names().count();
        let followed = |path: PathId| only.is_none_or(|only| only.get(path.idx()) == Some(&true));
        let names = index.paths.path_names().filter(|(id, _)| followed(*id));
        let mut paths: Vec<(&[u8], PathId)> = names.map(|(id, name)| (name, id)).collect();
        sort_on_threads(&mut paths);
        let mut slots = vec![NOWHERE; count];
        for (slot, (_, id)) in (0u32..).zip(&paths) {
            if let Some(held) = slots.get_mut(id.idx()) {
                *held = slot;
            }
        }
        let place = |name: &Vec<u8>| {
            let name = name.as_slice();
            let folder = name.last().is_none_or(|&b| b == b'/');
            let from = paths.partition_point(|p| p.0 < name);
            let after = |p: &(&[u8], PathId)| p.0 <= name || (folder && p.0.starts_with(name));
            let to = from + paths.get(from..).map_or(0, |p| p.partition_point(after));
            from as u32..to as u32
        };
        let named = of_each(steps.names().collect(), |names| {
            names.iter().map(place).collect::<Vec<_>>()
        });
        Following {
            index,
            steps,
            by_slot: paths.into_iter().map(|p| p.1).collect(),
            slots,
            named,
            out: Ancestry {
                whole: only.is_none(),
                ..Ancestry::default()
            },
        }
    }

    fn slot(&self, path: PathId) -> u32 {
        self.slots.get(path.idx()).copied().unwrap_or(NOWHERE)
    }

    fn matters(&self, commit: u32) -> bool {
        let steps = self.steps.of(commit as usize).unwrap_or_default();
        let followed = |path: PathId| self.slot(path) != NOWHERE;
        steps.iter().any(|s| followed(s.path))
            || self
                .steps
                .sides(commit as usize)
                .any(|side| match side.place {
                    Place::File(path) => followed(path),
                    place => !self.named_at(place).is_empty(),
                })
    }

    fn named_at(&self, place: Place) -> Range<u32> {
        match place {
            Place::File(path) => {
                let slot = self.slot(path);
                slot..slot.saturating_add(1)
            }
            Place::Named { part, name } => {
                let names = self.named.get(part).and_then(|names| names.get(name));
                names.cloned().unwrap_or_default()
            }
        }
    }

    fn tag(&self, version: u32) -> Tag {
        tag_of(&self.out, self.steps, version)
    }

    fn name(&self, path: PathId) -> &'a [u8] {
        self.index.paths.path_name(path).unwrap_or_default()
    }

    fn made(&mut self, commit: u32, step: u32, made: Made, tag: Tag) -> u64 {
        value(self.out.add(commit, step, made), tag)
    }

    fn alike(&self, went: &Went, path: PathId, tag: Tag) -> Option<u32> {
        let from = went.like.partition_point(|l| l.0 < begins(tag));
        let like = went.like.get(from..)?.iter();
        let like = like.take_while(|l| l.0 == begins(tag));
        let name = base(self.name(path));
        like.filter_map(|l| went.files.get(l.1 as usize))
            .filter_map(|&(path, held)| Some((self.name(path), version_in(held)?)))
            .filter(|&(_, version)| self.tag(version) == tag)
            .min_by(|a, b| {
                let named = |path: &[u8]| base(path) == name;
                named(b.0)
                    .cmp(&named(a.0))
                    .then_with(|| as_listed(a.0, b.0))
            })
            .map(|(_, version)| version)
    }

    fn any_of(&mut self, went: &mut Went) -> Stretch {
        *went.at.get_or_insert_with(|| {
            let from = self.out.gone.len() as u32;
            let files = went.files.iter();
            let files = files.map(|&(path, held)| (path, version_in(held).unwrap_or(UNTOLD)));
            self.out.gone.extend(files);
            let to = self.out.gone.len() as u32;
            Stretch { from, to }
        })
    }

    fn at(&self, slot: u32) -> PathId {
        let path = self.by_slot.get(slot as usize);
        path.copied().unwrap_or(PathId(0))
    }

    fn swap_submodule(&mut self, slot: u32, held: &mut Held) {
        let there = held.at(slot);
        if let Some(version) = version_in(there) {
            self.out.ended.insert(self.at(slot), version);
        }
        held.set(slot, if there == SUBMODULE { 0 } else { SUBMODULE });
    }

    fn step(&mut self, c: u32, held: &mut Held) {
        let steps = self.steps.of(c as usize).unwrap_or_default();
        let deleted = |slots: &Following<'_>, held: &Held| {
            let deleted = steps.iter().filter(|s| s.kind() == RawChangeKind::Deleted);
            Went::of(
                deleted
                    .map(|s| (s.path, held.at(slots.slot(s.path))))
                    .collect(),
            )
        };
        let mut went: Option<Went> = None;
        let mut now: Vec<(u32, u64)> = Vec::with_capacity(steps.len());
        for (i, step) in (0u32..).zip(steps) {
            let slot = self.slot(step.path);
            if slot == NOWHERE {
                continue;
            }
            let tag = step.after();
            let there = match step.kind() {
                RawChangeKind::Modified => held.at(slot),
                RawChangeKind::Added => 0,
                RawChangeKind::Deleted => {
                    now.push((slot, 0));
                    continue;
                }
            };
            let value = match version_in(there) {
                Some(old) if there >> 32 == begins(tag) && self.tag(old) == tag => continue,
                Some(old) => self.made(c, i, Made::From(old), tag),
                None => {
                    let went = went.get_or_insert_with(|| deleted(self, held));
                    match self.alike(went, step.path, tag) {
                        Some(version) => value(version, tag),
                        None if went.files.is_empty() => self.made(c, i, Made::New, tag),
                        None => {
                            let any = self.any_of(went);
                            self.made(c, i, Made::Moved(any), tag)
                        }
                    }
                }
            };
            now.push((slot, value));
        }
        for (slot, value) in now {
            held.set(slot, value);
        }
        for side in self.steps.sides(c as usize) {
            for slot in self.named_at(side.place) {
                self.swap_submodule(slot, held);
            }
        }
    }

    fn lost(&self, parent: usize, parents: &[Held], held: &Held, gone: &[(u32, usize)]) -> Went {
        let Some(theirs) = parents.get(parent) else {
            return Went::of(Vec::new());
        };
        let lost = if parent == 0 {
            let gone = gone.iter().map(|g| (g.0, theirs.at(g.0)));
            gone.filter(|g| version_in(g.1).is_some()).collect()
        } else {
            held.lacks(theirs)
        };
        Went::of(lost.into_iter().map(|(s, v)| (self.at(s), v)).collect())
    }

    fn merge(&mut self, c: u32, parents: &[Held], held: &mut Held) {
        let mut noted: Vec<(u32, usize)> = Vec::new();
        for side in self.steps.sides(c as usize) {
            let slots = self.named_at(side.place);
            if side.from == 0 {
                for slot in slots {
                    self.swap_submodule(slot, held);
                }
                continue;
            }
            let (out, steps) = (&self.out, self.steps);
            let same = |a: u64, b: u64| match (version_in(a), version_in(b)) {
                (Some(x), Some(y)) => {
                    a >> 32 == b >> 32 && tag_of(out, steps, x) == tag_of(out, steps, y)
                }
                _ => false,
            };
            held.take(parents, side.from, slots, &same, &mut noted);
        }

        let steps = self.steps.of(c as usize).unwrap_or_default();
        for step in steps {
            let slot = self.slot(step.path);
            let there = u64::from(step.kind() != RawChangeKind::Deleted);
            held.set(slot, there);
            if there == 0 {
                noted.push((slot, 0));
            }
        }
        let (gone, came): (Vec<_>, Vec<_>) = noted.into_iter().partition(|n| held.at(n.0) == 0);
        let mut went: Vec<Option<Went>> = parents.iter().map(|_| None).collect();
        for (slot, from) in came {
            let Some(tag) = version_in(held.at(slot)).map(|v| self.tag(v)) else {
                continue;
            };
            for (p, (parent, went)) in parents.iter().zip(&mut went).enumerate().take(from) {
                if let Some(version) = version_in(parent.at(slot)) {
                    if self.tag(version) == tag {
                        break;
                    }
                    continue;
                }
                let went = went.get_or_insert_with(|| self.lost(p, parents, held, &gone));
                if let Some(version) = self.alike(went, self.at(slot), tag) {
                    held.set(slot, value(version, tag));
                    break;
                }
            }
        }

        for (i, step) in (0u32..).zip(steps) {
            let (slot, tag) = (self.slot(step.path), step.after());
            if step.kind() == RawChangeKind::Deleted || slot == NOWHERE {
                continue;
            }
            let mut sources: Vec<Source> = Vec::new();
            let mut like = None;
            for (p, (parent, went)) in parents.iter().zip(&mut went).enumerate() {
                if let Some(version) = version_in(parent.at(slot)) {
                    if self.tag(version) == tag {
                        like = Some(version);
                        break;
                    }
                    sources.push(Source::Held(version));
                    continue;
                }
                let went = went.get_or_insert_with(|| self.lost(p, parents, held, &gone));
                like = self.alike(went, step.path, tag);
                if like.is_some() {
                    break;
                }
                if !went.files.is_empty() || !self.out.whole {
                    sources.push(Source::Moved(self.any_of(went)));
                }
            }
            let value = match (like, sources.as_slice()) {
                (Some(version), _) => value(version, tag),
                (None, []) => self.made(c, i, Made::New, tag),
                (None, _) => {
                    let from = self.out.sources.len() as u32;
                    self.out.sources.append(&mut sources);
                    let to = self.out.sources.len() as u32;
                    self.made(c, i, Made::Merged(Stretch { from, to }), tag)
                }
            };
            held.set(slot, value);
        }
    }
}

struct Holding {
    left: Vec<u32>,
    last: Option<(u32, Held)>,
    others: HashMap<u32, Held>,
    nothing: Held,
}

impl Holding {
    fn is_done(&mut self, commit: u32) -> bool {
        self.left.get_mut(commit as usize).is_some_and(|left| {
            *left = left.saturating_sub(1);
            *left == 0
        })
    }

    fn take(&mut self, commit: u32) -> Held {
        let done = self.is_done(commit);
        let held = match self.last.take_if(|last| last.0 == commit) {
            Some((_, held)) if done => Some(held),
            Some((commit, held)) => {
                self.last = Some((commit, held.clone()));
                Some(held)
            }
            None if done => self.others.remove(&commit),
            None => self.others.get(&commit).cloned(),
        };
        held.unwrap_or_else(|| self.nothing.clone())
    }

    fn keep(&mut self, commit: u32, held: Held) {
        if let Some((before, held)) = self.last.replace((commit, held)) {
            if self.left.get(before as usize).is_some_and(|&left| left > 0) {
                self.others.insert(before, held);
            }
        }
    }
}

type Seen<'a> = &'a mut dyn FnMut(u32, &dyn Fn(&[u8]) -> Option<Tag>);

/// Follows files through the history of a commit and says which version every version came from: without reading a file, only what cannot be told without is left open. The steps are those of all the commits of the Index. All its files are followed, or `only` some. What the commit `before` holds is told too, when the history has it.
pub(crate) fn trace<'p>(
    index: &Index,
    from: u32,
    steps: &Steps,
    parents: &dyn Fn(u32) -> &'p [u32],
    before: Option<u32>,
    only: Option<&[bool]>,
) -> Ancestry {
    trace_seeing(index, from, steps, parents, before, only, &mut |_, _| {})
}

fn trace_seeing<'p>(
    index: &Index,
    from: u32,
    steps: &Steps,
    parents: &dyn Fn(u32) -> &'p [u32],
    before: Option<u32>,
    only: Option<&[bool]>,
    seen: Seen<'_>,
) -> Ancestry {
    let mut following = Following::new(index, steps, only);
    let matters = |commits: &[u32]| {
        only?;
        let share = commits.len().div_ceil(4 * threads(MOST_PARTS)).max(1);
        let matter = of_each(commits.chunks(share).collect(), |commits| {
            let matter = commits.iter().map(|&c| following.matters(c));
            matter.collect::<Vec<bool>>()
        });
        Some(matter.concat())
    };
    let course = Course::of(from, index.commits.len(), parents, &matters);
    let (last, before) = (course.place(from), before.map(|c| course.place(c)));

    let nothing = Held::nothing(following.by_slot.len());
    let mut holding = Holding {
        left: vec![0; course.commits.len()],
        last: None,
        others: HashMap::default(),
        nothing,
    };
    let told = (0..course.commits.len()).flat_map(|n| course.parents(n));
    for &place in told.chain([&last]).chain(&before) {
        if let Some(left) = holding.left.get_mut(place as usize) {
            *left += 1;
        }
    }
    for (n, &c) in (0u32..).zip(&course.commits) {
        let held = match course.parents(n as usize) {
            [] | [_] => {
                let parent = course.parents(n as usize).first();
                let mut held = holding.take(parent.copied().unwrap_or(NOWHERE));
                following.step(c, &mut held);
                held
            }
            parents => {
                let parents: Vec<Held> = parents.iter().map(|&p| holding.take(p)).collect();
                let mut held = parents.first().cloned().unwrap_or_default();
                following.merge(c, &parents, &mut held);
                held
            }
        };
        seen(c, &|path| {
            let slot = following
                .by_slot
                .partition_point(|&p| following.name(p) < path);
            let there = held.at(slot as u32);
            let tag = version_in(there).map(|version| following.tag(version));
            let tag = tag.or((there == SUBMODULE).then_some(Tag::NONE))?;
            (following.name(*following.by_slot.get(slot)?) == path).then_some(tag)
        });
        holding.keep(n, held);
    }
    let held_before = before.map(|place| holding.take(place));
    let last = holding.take(last);
    let mut out = following.out;
    let files = |held: &Held| {
        let slots = following.slots.iter();
        slots.map(|&slot| version_in(held.at(slot))).collect()
    };
    out.held_before = held_before.as_ref().map(files).unwrap_or_default();
    out.held = files(&last);
    out
}

/// The tag of the blob a version is.
pub(crate) fn tag_of(ancestry: &Ancestry, steps: &Steps, version: u32) -> Tag {
    ancestry
        .versions
        .get(version as usize)
        .and_then(|v| steps.of(v.commit as usize)?.get(v.step as usize))
        .map_or(Tag::NONE, Step::after)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::panic, clippy::indexing_slicing)]

    use std::collections::BTreeMap;
    use std::path::Path;

    use super::super::course::reached;
    use super::super::related::related;
    use super::*;
    use crate::cache::{CacheOptions, RenameStore};
    use crate::gix_source::made::{git, history};
    use crate::trail::Trail;
    use crate::{index_from_scratch, parent_table, GixRepo};
    use commitscape_core::Oid;

    fn holds_what_git_says(made: &Path, repo: &GixRepo, index: &Index, trail: &Trail) -> usize {
        let table = parent_table(repo, index).unwrap();
        let parents = |c: u32| table.of(c as usize);
        let head = index.head_commit.unwrap();
        let head = index.commits.iter().position(|c| c.id == head).unwrap();
        let commits = reached(head as u32, index.commits.len(), &parents);
        let all: Vec<u32> = (0..index.commits.len() as u32).collect();
        let steps = trail.steps(index, &all);
        let paths: Vec<&[u8]> = index.paths.path_names().map(|(_, p)| p).collect();
        let halfway = commits.get(commits.len() / 2).copied();
        let (mut then, mut now) = (BTreeMap::new(), BTreeMap::new());
        let mut checked = 0;
        let mut see = |c: u32, held: &dyn Fn(&[u8]) -> Option<Tag>| {
            let id = index.commits.get(c as usize).unwrap().id;
            let listed = git(made, &["ls-tree", "-r", "-z", &id.to_hex()]);
            let git_says: BTreeMap<&[u8], Tag> = listed
                .split('\0')
                .filter_map(|line| {
                    let (entry, path) = line.split_once('\t')?;
                    let mut entry = entry.split(' ').skip(1);
                    let blob = entry.next()? == "blob";
                    let id = Oid::from_hex(entry.next()?).unwrap();
                    let tag = if blob { Tag::of(&id) } else { Tag::NONE };
                    let known = blob || paths.contains(&path.as_bytes());
                    known.then_some((path.as_bytes(), tag))
                })
                .collect();
            let ours: BTreeMap<&[u8], Tag> =
                paths.iter().filter_map(|&p| Some((p, held(p)?))).collect();
            assert_eq!(ours, git_says, "{id}, {:?}", steps.of(c as usize));
            if halfway == Some(c) {
                then = ours.clone();
            }
            now = ours;
            checked += 1;
        };
        let head = head as u32;
        let ancestry = trace_seeing(index, head, &steps, &parents, halfway, None, &mut see);
        assert!(ancestry.whole);
        for (id, path) in index.paths.path_names() {
            let version = ancestry.held_before(id);
            let tag = version.map(|v| tag_of(&ancestry, &steps, v));
            assert_eq!(tag.as_ref(), then.get(path).filter(|t| !t.is_none()));
        }
        for file in &index.head {
            let version = ancestry.held(file.path).or(ancestry.ended(file.path));
            let tag = version.map(|v| tag_of(&ancestry, &steps, v));
            let there = now.get(index.paths.path_name(file.path).unwrap());
            let there = there.is_some_and(|t: &Tag| !t.is_none());
            assert!(tag == Some(Tag::of(&file.blob)) || !there, "{file:?}");
        }
        for (n, version) in ancestry.versions.iter().enumerate() {
            let before = match ancestry.made(version) {
                Made::New => Vec::new(),
                Made::From(v) => vec![v],
                Made::Moved(at) => {
                    let gone = ancestry.gone.get(at.range()).unwrap();
                    gone.iter().map(|g| g.1).collect()
                }
                Made::Merged(at) => {
                    let sources = ancestry.sources.get(at.range()).unwrap();
                    let one = |s: &Source| match s {
                        Source::Held(v) => vec![*v],
                        Source::Moved(at) => {
                            let gone = ancestry.gone.get(at.range()).unwrap();
                            gone.iter().map(|g| g.1).collect()
                        }
                    };
                    sources.iter().flat_map(one).collect()
                }
            };
            assert!(before.iter().all(|&v| (v as usize) < n));
            assert_eq!(before.is_empty(), ancestry.made(version) == Made::New);
        }
        checked
    }

    #[test]
    fn every_commit_is_followed_to_hold_just_the_files_git_says_it_does() {
        let mut checked = 0;
        for seed in 61..=70 {
            let made = history(seed, 300);
            let repo = GixRepo::open(made.path()).unwrap();
            let index = index_from_scratch(&repo).unwrap();
            let trail = Trail::of(&repo, None, &index).unwrap();
            checked += holds_what_git_says(made.path(), &repo, &index, &trail);
        }
        assert!(checked > 200, "{checked}");
    }

    #[test]
    fn a_trail_added_to_as_the_head_moves_says_what_each_commit_holds() {
        for seed in 81..=83 {
            let made = history(seed, 120);
            let line = git(made.path(), &["rev-list", "--topo-order", "HEAD"]);
            let line: Vec<&str> = line.lines().collect();
            let dir = tempfile::tempdir().unwrap();
            let options = CacheOptions {
                root: Some(dir.path().to_path_buf()),
                key: Some("acme/made".to_string()),
            };
            for back in [30, 12, 5, 9, 1, 0] {
                let head = line.get(back).or(line.last()).unwrap();
                git(made.path(), &["update-ref", "refs/heads/main", head]);
                let repo = GixRepo::open(made.path()).unwrap();
                let mut loaded = crate::load(&repo, &options, &mut |_| {}).unwrap();
                let trail = loaded.trail(&repo, &options).unwrap();
                holds_what_git_says(made.path(), &repo, &loaded.index, &trail);
            }
        }
    }

    fn same_past(all: &Ancestry, some: &Ancestry, from: (u32, u32), steps: &Steps) -> usize {
        let mut left = vec![from];
        let mut seen = std::collections::HashSet::new();
        while let Some((x, y)) = left.pop() {
            if !seen.insert((x, y)) {
                continue;
            }
            let (a, b) = (all.versions[x as usize], some.versions[y as usize]);
            assert_eq!((a.commit, a.step), (b.commit, b.step));
            let gone = |of: &Ancestry, at: Stretch| of.gone.get(at.range()).unwrap().to_vec();
            match (all.made(&a), some.made(&b)) {
                (Made::New, Made::New) => {}
                (Made::From(x), Made::From(y)) => left.push((x, y)),
                (Made::Moved(x), Made::Moved(y)) => {
                    let (x, y) = (gone(all, x), gone(some, y));
                    let paths = |gone: &[(PathId, u32)]| -> Vec<PathId> {
                        gone.iter().map(|g| g.0).collect()
                    };
                    assert_eq!(paths(&x), paths(&y));
                    let told = x.iter().zip(&y).filter(|(_, y)| y.1 != UNTOLD);
                    left.extend(told.map(|(x, y)| (x.1, y.1)));
                }
                (made, Made::Merged(y)) => {
                    let mut ours = match made {
                        Made::Merged(x) => all.sources[x.range()].iter(),
                        _ => [].iter(),
                    };
                    for y in &some.sources[y.range()] {
                        match y {
                            Source::Held(y) => {
                                let Some(Source::Held(x)) = ours.find(held_one) else {
                                    panic!("{a:?} is made from less than {b:?}");
                                };
                                left.push((*x, *y));
                            }
                            Source::Moved(_) => {}
                        }
                    }
                    assert_eq!(ours.find(held_one), None);
                }
                (a, b) => panic!("{a:?} and {b:?}"),
            }
            assert_eq!(tag_of(all, steps, x), tag_of(some, steps, y));
        }
        seen.len()
    }

    fn held_one(source: &&Source) -> bool {
        matches!(source, Source::Held(_))
    }

    #[test]
    fn some_files_followed_alone_have_the_past_they_have_among_all() {
        let (mut met, mut alone) = (0, 0);
        for seed in 91..=96 {
            let made = history(seed, 300);
            let repo = GixRepo::open(made.path()).unwrap();
            let index = index_from_scratch(&repo).unwrap();
            let trail = Trail::of(&repo, None, &index).unwrap();
            let table = parent_table(&repo, &index).unwrap();
            let parents = |c: u32| table.of(c as usize);
            let count = index.commits.len() as u32;
            let steps = trail.steps(&index, &(0..count).collect::<Vec<_>>());
            for from in [count - 1, count / 2, count / 3] {
                let all = trace(&index, from, &steps, &parents, None, None);
                for (path, _) in index.paths.path_names() {
                    let renames = RenameStore::default();
                    let only = related(&index, &steps, &renames, &[path]);
                    let Some(only) = only else {
                        continue;
                    };
                    alone += 1;
                    let some = trace(&index, from, &steps, &parents, None, Some(&only));
                    match (all.held(path), some.held(path)) {
                        (Some(x), Some(y)) => met += same_past(&all, &some, (x, y), &steps),
                        (x, y) => assert_eq!(x, y),
                    }
                }
            }
        }
        assert!(alone > 100 && met > 500, "{alone} files, {met} versions");
    }

    #[test]
    fn paths_order_as_git_lists_them() {
        let listed: [&[u8]; 7] = [b"a", b"a-b", b"z", b"a-b/a", b"a/z", b"a/b/c", b"b/a"];
        for (i, a) in listed.iter().enumerate() {
            for (j, b) in listed.iter().enumerate() {
                assert_eq!(as_listed(a, b), i.cmp(&j));
            }
        }
    }
}
