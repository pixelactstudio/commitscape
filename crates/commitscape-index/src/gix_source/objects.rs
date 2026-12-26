use std::ops::Range;
use std::path::PathBuf;
use std::sync::OnceLock;

use commitscape_core::Oid;
use foldhash::HashMap;
use gix::odb::pack;
use gix::zlib::{Inflate, Status};

use crate::id_search::{first_guess, place_of_id};
use crate::threads::of_each;

const MOST_EXPANSION: usize = 1032;

const LONGEST_CHAIN: usize = 1 << 16;

const IDS_A_BUCKET: usize = 64;

const FEWEST_BUCKETS: usize = 1 << 16;

const BUCKETS_A_PART: usize = 1 << 13;

const OBJECTS_A_COMMIT: usize = 64;

const IDS_A_PART: usize = 1 << 16;

const OFFSETS_A_PART: u32 = 1 << 20;

const LOOKED_UP_TOGETHER: usize = 64;

const STEPS_TOWARDS_AN_ID: u32 = 3;

const BYTES_ASKED_FOR: u64 = 64;

const OFFSET_MASK: u128 = (1 << 40) - 1;

const SPARE_BYTES: usize = 320;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Commit,
    Tree,
    Blob,
    Tag,
}

/// Where an object lies: its pack, and the offset of its entry there. The entries of one pack order as they lie in it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(super) struct At(u64);

impl At {
    const OFFSET_BITS: u32 = 48;

    pub fn new(pack: usize, offset: u64) -> Option<At> {
        let pack = u64::from(u16::try_from(pack).ok()?);
        (offset >> Self::OFFSET_BITS == 0).then_some(At((pack << Self::OFFSET_BITS) | offset))
    }

    fn pack(self) -> usize {
        (self.0 >> Self::OFFSET_BITS) as usize
    }

    fn offset(self) -> u64 {
        self.0 & ((1 << Self::OFFSET_BITS) - 1)
    }

    /// The pack it is in, and which of the stretches of `every` bytes of that pack.
    pub fn stretch(self, every: u64) -> (usize, usize) {
        (self.pack(), (self.offset() / every.max(1)) as usize)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stored {
    Whole(Kind),
    Delta(At),
}

/// One entry of a pack: whether it holds an object whole or as a delta of another, how long that is inflated, and its bytes, which run on past its end.
#[derive(Debug, Clone, Copy)]
pub(super) struct Entry<'p> {
    pub stored: Stored,
    pub size: usize,
    packed: &'p [u8],
}

struct Pack {
    index: pack::index::File,
    data: pack::data::File,
    table: OnceLock<Table>,
}

struct Table {
    shift: u32,
    starts: Vec<u32>,
    places: Vec<u128>,
}

impl Table {
    fn of<'i>(
        count: u32,
        id: impl Fn(u32) -> &'i [u8] + Sync,
        offset: impl Fn(u32) -> u64 + Sync,
    ) -> Table {
        let buckets = (count as usize / IDS_A_BUCKET)
            .next_power_of_two()
            .clamp(FEWEST_BUCKETS, 1 << 24);
        let shift = 32 - buckets.trailing_zeros();
        let first_from = |bucket: usize| {
            let (mut low, mut high) = (0, count);
            while low < high {
                let middle = low + (high - low) / 2;
                if ((head(id(middle)) >> shift) as usize) < bucket {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }
            low
        };
        let mut starts = vec![count; buckets + 1];
        let parts: Vec<(usize, &mut [u32])> = (0..)
            .step_by(BUCKETS_A_PART)
            .zip(starts.chunks_mut(BUCKETS_A_PART))
            .collect();
        of_each(parts, |(first, part)| {
            let mut position = first_from(first);
            for (bucket, start) in (first..).zip(part) {
                while position < count && ((head(id(position)) >> shift) as usize) < bucket {
                    position += 1;
                }
                *start = position;
            }
        });
        let mut places = vec![0u128; count as usize];
        commitscape_map::in_large_pages(&mut places);
        let parts: Vec<(u32, &mut [u128])> = (0..count)
            .step_by(IDS_A_PART)
            .zip(places.chunks_mut(IDS_A_PART))
            .collect();
        of_each(parts, |(first, part)| {
            for (position, place) in (first..).zip(part) {
                *place = middle(id(position)) | u128::from(offset(position));
            }
        });
        Table {
            shift,
            starts,
            places,
        }
    }

    fn likely(&self, id: &Oid) -> Option<(&[u128], usize)> {
        let head = head(&id.0);
        let bucket = (head >> self.shift) as usize;
        let (from, to) = (*self.starts.get(bucket)?, *self.starts.get(bucket + 1)?);
        let places = self.places.get(from as usize..to as usize)?;
        let share = u64::from(head << (32 - self.shift));
        Some((places, ((share * places.len() as u64) >> 32) as usize))
    }

    fn near(&self, id: &Oid) -> u64 {
        let place = self.likely(id).and_then(|(places, n)| places.get(n));
        place.map_or(0, |place| *place as u64)
    }

    fn offset(&self, id: &Oid) -> Option<u64> {
        let (places, likely) = self.likely(id)?;
        let (before, after) = places.split_at_checked(likely)?;
        let (wanted, id_of) = (middle(&id.0), |place: u128| place & !OFFSET_MASK);
        let found = match after.first() {
            Some(&place) if id_of(place) <= wanted => {
                after.iter().find(|&&place| id_of(place) >= wanted)
            }
            _ => before.iter().rev().find(|&&place| id_of(place) <= wanted),
        };
        let place = *found?;
        (id_of(place) == wanted).then_some((place & OFFSET_MASK) as u64)
    }
}

fn head(id: &[u8]) -> u32 {
    id.first_chunk::<4>().map_or(0, |b| u32::from_be_bytes(*b))
}

fn middle(id: &[u8]) -> u128 {
    let bytes = id.get(2..).and_then(|rest| rest.first_chunk::<16>());
    bytes.map_or(0, |b| u128::from_be_bytes(*b) & !OFFSET_MASK)
}

impl Pack {
    fn id(&self, position: u32) -> &[u8] {
        self.index.oid_at_index(position).as_bytes()
    }

    fn offset(&self, id: &Oid) -> Option<u64> {
        if let Some(table) = self.table.get() {
            return table.offset(id);
        }
        let at = place_of_id(&id.0, self.count(), |at| Some(self.id(at as u32)))?;
        Some(self.index.pack_offset_at_index(at as u32))
    }

    fn near(&self, id: &Oid) -> u64 {
        match self.table.get() {
            Some(table) => table.near(id),
            None if self.count() == 0 => 0,
            None => {
                let guess = first_guess(&id.0, self.count());
                self.id(guess as u32).first().copied().map_or(0, u64::from)
            }
        }
    }

    fn count(&self) -> usize {
        self.index.num_objects() as usize
    }

    fn starting_with<'a>(&'a self, start: &'a [u8]) -> impl Iterator<Item = u32> + 'a {
        let from = self.first_from(start);
        (from..self.index.num_objects()).take_while(move |&n| self.id(n).starts_with(start))
    }

    fn first_from(&self, start: &[u8]) -> u32 {
        let count = self.index.num_objects();
        let is_before = |n: u32| n < count && self.id(n) < start;
        let mut near = 0;
        for _ in 0..count.min(STEPS_TOWARDS_AN_ID) {
            let away = i128::from(head(start)) - i128::from(head(self.id(near)));
            let place = i128::from(near) + ((away * i128::from(count)) >> u32::BITS);
            near = place.clamp(0, i128::from(count) - 1) as u32;
        }
        let (mut low, mut high, mut step) = (near, near, 1u32);
        while is_before(high) {
            (low, high) = (high + 1, high.saturating_add(step).min(count));
            step = step.saturating_mul(2);
        }
        while low > 0 && !is_before(low - 1) {
            (low, high) = ((low - 1).saturating_sub(step), low - 1);
            step = step.saturating_mul(2);
        }
        while low < high {
            let middle = low + (high - low) / 2;
            if is_before(middle) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        low
    }

    fn stretches(&self, every: u64) -> Vec<Option<u64>> {
        let count = self.index.num_objects();
        let stretches = (self.data.pack_end() as u64 / every + 1) as usize;
        let parts: Vec<Range<u32>> = (0..count.div_ceil(OFFSETS_A_PART))
            .map(|n| n * OFFSETS_A_PART..((n + 1) * OFFSETS_A_PART).min(count))
            .collect();
        let found = of_each(parts, |part| {
            let mut first = vec![u64::MAX; stretches];
            for position in part {
                let offset = self.index.pack_offset_at_index(position);
                if let Some(first) = first.get_mut((offset / every) as usize) {
                    *first = offset.min(*first);
                }
            }
            first
        });
        let mut first = vec![u64::MAX; stretches];
        for part in found {
            for (first, offset) in first.iter_mut().zip(part) {
                *first = offset.min(*first);
            }
        }
        first
            .into_iter()
            .map(|offset| (offset != u64::MAX).then_some(offset))
            .collect()
    }

    fn fits_a_table(&self) -> bool {
        self.data.pack_end() as u128 <= OFFSET_MASK
    }

    fn spread(&self) -> Table {
        Table::of(
            self.index.num_objects(),
            |position| self.id(position),
            |position| self.index.pack_offset_at_index(position),
        )
    }
}

/// A repository's packs and those of its alternates, read in place.
pub(super) struct Packs {
    packs: Vec<Pack>,
}

impl Packs {
    /// Opens every pack with a readable index in the repository's object folder and its alternates, the largest first. Loose objects are not found in them, and none at all is where some objects are replaced by others: those are left to gix.
    pub fn open(store: &gix::odb::Store) -> Packs {
        if store.replacements().next().is_some() {
            return Packs { packs: Vec::new() };
        }
        let hash = store.object_hash();
        let mut folders = vec![store.path().to_path_buf()];
        folders.extend(store.alternate_db_paths().unwrap_or_default());
        let mut packs: Vec<Pack> = folders
            .iter()
            .flat_map(|f| indexes(f.join("pack")))
            .filter_map(|path| {
                Some(Pack {
                    data: pack::data::File::at(path.with_extension("pack"), hash).ok()?,
                    index: pack::index::File::at(path, hash).ok()?,
                    table: OnceLock::new(),
                })
            })
            .collect();
        packs.sort_by_key(|p| std::cmp::Reverse(p.index.num_objects()));
        packs.truncate(usize::from(u16::MAX));
        Packs { packs }
    }

    /// Readies the packs for finding many ids: each then takes a look at one bucket of a few ids, where it otherwise bisects.
    pub fn ready_for_many(&self) {
        for pack in self.packs.iter().filter(|p| p.fits_a_table()) {
            pack.table.get_or_init(|| pack.spread());
        }
    }

    /// Whether finding what so many commits name takes longer than readying the packs for it.
    pub fn is_many(&self, commits: usize) -> bool {
        commits * OBJECTS_A_COMMIT > self.objects()
    }

    pub fn objects(&self) -> usize {
        self.packs.iter().map(Pack::count).sum()
    }

    pub fn find(&self, id: &Oid) -> Option<At> {
        let mut packs = self.packs.iter().enumerate();
        packs.find_map(|(n, pack)| At::new(n, pack.offset(id)?))
    }

    /// The objects whose ids begin with these bytes, each with where it lies.
    pub fn starting_with<'a>(&'a self, start: &'a [u8]) -> impl Iterator<Item = (Oid, At)> + 'a {
        self.packs.iter().enumerate().flat_map(move |(n, pack)| {
            pack.starting_with(start).filter_map(move |position| {
                let at = At::new(n, pack.index.pack_offset_at_index(position))?;
                Some((Oid::from_bytes(pack.id(position))?, at))
            })
        })
    }

    /// Finds many ids. Where they likely lie is read for a few of them at once first: waiting for memory is most of what finding one takes, and it answers many reads in about the time of one.
    pub fn find_all(&self, ids: &[Oid], found: &mut Vec<Option<At>>) {
        let mut last: Option<(&Oid, Option<At>)> = None;
        for ids in ids.chunks(LOOKED_UP_TOGETHER) {
            if let Some(pack) = self.packs.first() {
                std::hint::black_box(ids.iter().fold(0, |all, id| all ^ pack.near(id)));
            }
            for id in ids {
                let at = match last {
                    Some((before, at)) if before == id => at,
                    _ => self.find(id),
                };
                last = Some((id, at));
                found.push(at);
            }
        }
    }

    /// Reads where many entries start, all at once, for them to be at hand when they are read one by one.
    pub fn ask_for(&self, places: impl Iterator<Item = At>) {
        let first = |at: At| {
            let data = &self.packs.get(at.pack())?.data;
            let entry = data.entry_slice(at.offset()..at.offset() + BYTES_ASKED_FOR)?;
            Some(entry.first()? ^ entry.last()?)
        };
        std::hint::black_box(places.fold(0, |all, at| all ^ first(at).unwrap_or(0)));
    }

    /// The first entry in each stretch of `every` bytes of each pack, where there is one.
    pub fn stretches(&self, every: u64) -> Vec<Vec<Option<At>>> {
        self.packs
            .iter()
            .enumerate()
            .map(|(n, pack)| {
                let firsts = pack.stretches(every.max(1));
                firsts.into_iter().map(|o| At::new(n, o?)).collect()
            })
            .collect()
    }

    fn after(&self, at: At, entry: &Entry<'_>, taken: usize) -> Option<At> {
        let end = self.packs.get(at.pack())?.data.pack_end();
        let next = end.checked_sub(entry.packed.len())? + taken;
        At::new(at.pack(), next as u64).filter(|_| taken > 0)
    }

    pub fn entry(&self, at: At) -> Option<Entry<'_>> {
        let pack = self.packs.get(at.pack())?;
        let end = pack.data.pack_end() as u64;
        let mut rest = pack.data.entry_slice(at.offset()..end.max(at.offset()))?;
        let first = byte(&mut rest)?;
        let mut size = u64::from(first & 0x0f);
        let (mut more, mut shift) = (first & 0x80 != 0, 4u32);
        while more {
            let next = byte(&mut rest)?;
            if shift > 57 {
                return None;
            }
            size |= u64::from(next & 0x7f) << shift;
            shift += 7;
            more = next & 0x80 != 0;
        }
        let stored = match (first >> 4) & 7 {
            1 => Stored::Whole(Kind::Commit),
            2 => Stored::Whole(Kind::Tree),
            3 => Stored::Whole(Kind::Blob),
            4 => Stored::Whole(Kind::Tag),
            6 => {
                let mut next = byte(&mut rest)?;
                let mut back = u64::from(next & 0x7f);
                while next & 0x80 != 0 {
                    next = byte(&mut rest)?;
                    back = back.checked_add(1)?.checked_mul(128)? | u64::from(next & 0x7f);
                }
                let offset = at.offset().checked_sub(back).filter(|_| back > 0)?;
                Stored::Delta(At::new(at.pack(), offset)?)
            }
            7 => {
                let (id, after) = rest.split_first_chunk::<20>()?;
                rest = after;
                Stored::Delta(At::new(at.pack(), pack.offset(&Oid(*id))?)?)
            }
            _ => return None,
        };
        let size = usize::try_from(size).ok()?;
        (size <= rest.len().saturating_mul(MOST_EXPANSION)).then_some(Entry {
            stored,
            size,
            packed: rest,
        })
    }
}

fn indexes(folder: PathBuf) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "idx"))
        .collect();
    found.sort();
    found
}

fn byte(rest: &mut &[u8]) -> Option<u8> {
    let (first, after) = rest.split_first()?;
    *rest = after;
    Some(*first)
}

/// Bytes written over and over: as long as the longest it held, so no use of it clears what the next one overwrites.
#[derive(Default)]
pub(super) struct Scratch {
    bytes: Vec<u8>,
    len: usize,
}

impl Scratch {
    /// Room for so many bytes, and some to spare.
    pub fn room(&mut self, len: usize) -> &mut [u8] {
        let wide = len + SPARE_BYTES;
        if self.bytes.len() < wide {
            self.bytes.resize(wide.next_power_of_two(), 0);
        }
        self.len = len;
        self.bytes.get_mut(..wide).unwrap_or_default()
    }

    pub fn held(&self) -> &[u8] {
        self.bytes.get(..self.len).unwrap_or_default()
    }
}

/// Inflates the entries of packs, each in one step into room of its known size. Those that start with the fixed codes, as most short ones do, have a decoder of their own, which then keeps the tables of these codes.
#[derive(Default)]
pub(super) struct Inflater {
    fixed: Inflate,
    other: Inflate,
}

impl Inflater {
    /// Adds what an entry holds to the bytes, and says how many packed bytes that took.
    pub fn inflate_onto(&mut self, entry: &Entry<'_>, bytes: &mut Vec<u8>) -> Option<usize> {
        let from = bytes.len();
        bytes.resize(from + entry.size + SPARE_BYTES, 0);
        let taken = self.inflate(entry, bytes.get_mut(from..)?);
        bytes.truncate(from + entry.size);
        taken
    }

    /// Writes what an entry holds to the start of `out`, which is at least that long, and says how many packed bytes that took: none for an empty entry, which is not read.
    pub fn inflate(&mut self, entry: &Entry<'_>, out: &mut [u8]) -> Option<usize> {
        if entry.size == 0 {
            return Some(0);
        }
        let (status, taken, written) = self.decoder(entry).once(entry.packed, out).ok()?;
        (status == Status::StreamEnd && written == entry.size).then_some(taken)
    }

    /// The first bytes an entry inflates to, as many as there is room for.
    pub fn start<'o>(&mut self, entry: &Entry<'_>, out: &'o mut [u8]) -> Option<&'o [u8]> {
        let (_, _, written) = self.decoder(entry).prefix(entry.packed, out).ok()?;
        out.get(..written)
    }

    fn decoder(&mut self, entry: &Entry<'_>) -> &mut Inflate {
        let is_fixed = entry.packed.get(2).is_some_and(|b| (b >> 1) & 3 == 1);
        let decoder = match is_fixed {
            true => &mut self.fixed,
            false => &mut self.other,
        };
        decoder.reset();
        decoder
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Step<'d> {
    Copy(Range<usize>),
    Insert(&'d [u8]),
}

impl Step<'_> {
    /// How many bytes it makes.
    pub fn len(&self) -> usize {
        match self {
            Step::Copy(range) => range.len(),
            Step::Insert(text) => text.len(),
        }
    }
}

/// A delta: how long the object it is made from and the object it makes are, and the steps that make one from the other.
#[derive(Debug, Clone, Copy)]
pub(super) struct Delta<'d> {
    pub from: usize,
    pub to: usize,
    steps: &'d [u8],
}

fn delta_size(rest: &mut &[u8]) -> Option<usize> {
    let (mut size, mut shift) = (0u64, 0u32);
    loop {
        let next = byte(rest)?;
        if shift > 56 {
            return None;
        }
        size |= u64::from(next & 0x7f) << shift;
        shift += 7;
        if next & 0x80 == 0 {
            return usize::try_from(size).ok();
        }
    }
}

impl<'d> Delta<'d> {
    pub fn of(mut bytes: &'d [u8]) -> Option<Delta<'d>> {
        Some(Delta {
            from: delta_size(&mut bytes)?,
            to: delta_size(&mut bytes)?,
            steps: bytes,
        })
    }

    pub fn is_done(&self) -> bool {
        self.steps.is_empty()
    }

    /// The next step, or None when the delta breaks off or says something no delta does.
    pub fn step(&mut self) -> Option<Step<'d>> {
        let command = byte(&mut self.steps)?;
        if command & 0x80 == 0 {
            let (text, after) = self.steps.split_at_checked(usize::from(command))?;
            self.steps = after;
            return (command != 0).then_some(Step::Insert(text));
        }
        let mut number = |bits: Range<u32>| {
            let first = bits.start;
            bits.filter(|b| (command >> b) & 1 == 1)
                .try_fold(0usize, |n, b| {
                    Some(n | (usize::from(byte(&mut self.steps)?) << (8 * (b - first))))
                })
        };
        let (start, len) = (number(0..4)?, number(4..7)?);
        let end = start.checked_add(if len == 0 { 0x10000 } else { len })?;
        (end <= self.from).then_some(Step::Copy(start..end))
    }

    /// Makes the object the delta stands for from the one it was made against.
    pub fn apply(mut self, base: &[u8]) -> Option<Vec<u8>> {
        if base.len() != self.from {
            return None;
        }
        let mut out = Vec::with_capacity(self.to);
        while !self.is_done() {
            let part = match self.step()? {
                Step::Copy(range) => base.get(range)?,
                Step::Insert(text) => text,
            };
            if out.len() + part.len() > self.to {
                return None;
            }
            out.extend_from_slice(part);
        }
        (out.len() == self.to).then_some(out)
    }
}

struct Kept {
    at: At,
    after: Option<At>,
    kind: Kind,
    bytes: Vec<u8>,
    used: bool,
    live: bool,
}

/// Reads whole objects, following each delta chain up to the first object it still holds and coming down from there: objects read in the order they lie in a pack inflate about once each. It holds up to the bytes it was given of the objects it read last.
pub(super) struct Objects<'p> {
    packs: &'p Packs,
    inflater: Inflater,
    inflated: Scratch,
    chain: Vec<(At, Entry<'p>)>,
    kept: Vec<Kept>,
    free: Vec<usize>,
    place: HashMap<At, usize>,
    hand: usize,
    held: usize,
    room: usize,
}

impl<'p> Objects<'p> {
    pub fn new(packs: &'p Packs, room: usize) -> Objects<'p> {
        Objects {
            packs,
            inflater: Inflater::default(),
            inflated: Scratch::default(),
            chain: Vec::new(),
            kept: Vec::new(),
            free: Vec::new(),
            place: HashMap::default(),
            hand: 0,
            held: 0,
            room,
        }
    }

    /// The object at a place in the packs, or None when what lies there cannot be read.
    pub fn read(&mut self, at: At) -> Option<(Kind, &[u8])> {
        let slot = self.resolve(at)?;
        self.kept.get(slot).map(|k| (k.kind, k.bytes.as_slice()))
    }

    /// The object at a place in the packs, and the place of the one after it. One that is stored whole is not held: few of those that are read on after another are deltas.
    pub fn read_on(&mut self, at: At) -> Option<(Kind, &[u8], Option<At>)> {
        let entry = self.packs.entry(at)?;
        if let Stored::Whole(kind) = entry.stored {
            let room = self.inflated.room(entry.size);
            let taken = self.inflater.inflate(&entry, room)?;
            let after = self.packs.after(at, &entry, taken);
            return Some((kind, self.inflated.held(), after));
        }
        let slot = self.resolve(at)?;
        self.kept
            .get(slot)
            .map(|k| (k.kind, k.bytes.as_slice(), k.after))
    }

    fn resolve(&mut self, at: At) -> Option<usize> {
        self.chain.clear();
        let mut next = at;
        let mut slot = loop {
            if let Some(&slot) = self.place.get(&next) {
                if let Some(k) = self.kept.get_mut(slot) {
                    k.used = true;
                }
                break slot;
            }
            let entry = self.packs.entry(next)?;
            match entry.stored {
                Stored::Whole(kind) => {
                    let mut bytes = Vec::new();
                    let taken = self.inflater.inflate_onto(&entry, &mut bytes)?;
                    let after = self.packs.after(next, &entry, taken);
                    break self.keep(next, after, kind, bytes);
                }
                Stored::Delta(base) => {
                    if self.chain.len() >= LONGEST_CHAIN {
                        return None;
                    }
                    self.chain.push((next, entry));
                    next = base;
                }
            }
        };
        while let Some((next, entry)) = self.chain.pop() {
            let taken = self
                .inflater
                .inflate(&entry, self.inflated.room(entry.size))?;
            let after = self.packs.after(next, &entry, taken);
            let base = self.kept.get(slot)?;
            let bytes = Delta::of(self.inflated.held())?.apply(&base.bytes)?;
            let kind = base.kind;
            slot = self.keep(next, after, kind, bytes);
        }
        Some(slot)
    }

    fn keep(&mut self, at: At, after: Option<At>, kind: Kind, bytes: Vec<u8>) -> usize {
        self.held += bytes.len();
        while self.held > self.room && !self.place.is_empty() {
            self.hand = (self.hand + 1) % self.kept.len().max(1);
            let Some(old) = self.kept.get_mut(self.hand) else {
                break;
            };
            if !old.live || std::mem::take(&mut old.used) {
                continue;
            }
            old.live = false;
            self.held -= std::mem::take(&mut old.bytes).len();
            self.place.remove(&old.at);
            self.free.push(self.hand);
        }
        let kept = Kept {
            at,
            after,
            kind,
            bytes,
            used: false,
            live: true,
        };
        let slot = match self.free.pop() {
            Some(slot) => {
                if let Some(old) = self.kept.get_mut(slot) {
                    *old = kept;
                }
                slot
            }
            None => {
                self.kept.push(kept);
                self.kept.len() - 1
            }
        };
        self.place.insert(at, slot);
        slot
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

    use std::path::Path;

    use super::super::made::{git, history, Random};
    use super::*;

    impl Packs {
        fn listed(&self) -> Vec<(At, Oid)> {
            self.packs
                .iter()
                .enumerate()
                .flat_map(|(n, p)| {
                    (0..p.index.num_objects()).map(move |i| {
                        (
                            At::new(n, p.index.pack_offset_at_index(i)).expect("a place"),
                            Oid::from_bytes(p.id(i)).expect("an id"),
                        )
                    })
                })
                .collect()
        }
    }

    fn kind_of(kind: gix::objs::Kind) -> Kind {
        match kind {
            gix::objs::Kind::Commit => Kind::Commit,
            gix::objs::Kind::Tree => Kind::Tree,
            gix::objs::Kind::Blob => Kind::Blob,
            gix::objs::Kind::Tag => Kind::Tag,
        }
    }

    fn same_as_gix(dir: &Path) -> Vec<Stored> {
        let repo = gix::open(dir).expect("a repository");
        let sync = repo.clone().into_sync();
        let packs = Packs::open(&sync.objects);
        let mut listed = packs.listed();
        assert_eq!(listed.len(), packs.objects());
        let expected: HashMap<Oid, (Kind, Vec<u8>)> = listed
            .iter()
            .map(|(_, id)| {
                let id = gix::ObjectId::try_from(id.0.as_slice()).expect("an id");
                let object = repo.find_object(id).expect("an object");
                (
                    Oid::from_bytes(id.as_bytes()).expect("an id"),
                    (kind_of(object.kind), object.data.clone()),
                )
            })
            .collect();
        for ready in [false, true] {
            if ready {
                packs.ready_for_many();
            }
            for (_, id) in &listed {
                let at = packs.find(id).expect("an id it lists");
                let (kind, bytes) = &expected[id];
                let mut objects = Objects::new(&packs, 0);
                assert_eq!(objects.read(at), Some((*kind, bytes.as_slice())));
                let mut room = [0; 9];
                let entry = packs.entry(at).expect("an entry");
                let start = Inflater::default().start(&entry, &mut room).expect("bytes");
                assert_eq!(start.len(), entry.size.min(9));
                for len in [1, 5, 20] {
                    let start = &id.0[..len];
                    let mut found: Vec<Oid> = packs.starting_with(start).map(|f| f.0).collect();
                    let alike = expected.keys().filter(|other| other.0.starts_with(start));
                    let mut alike: Vec<Oid> = alike.copied().collect();
                    found.sort_unstable();
                    found.dedup();
                    alike.sort_unstable();
                    assert_eq!(found, alike);
                }
            }
            let twice = listed.iter().flat_map(|(_, id)| [*id, *id, Oid::ZERO]);
            let ids: Vec<Oid> = twice.collect();
            let mut found = Vec::new();
            packs.find_all(&ids, &mut found);
            assert!(found.into_iter().eq(ids.iter().map(|id| packs.find(id))));
            for n in 0..500u32 {
                let mut missing = [0u8; 20];
                missing[..4].copy_from_slice(&n.wrapping_mul(0x0101_0100).to_be_bytes());
                assert_eq!(packs.find(&Oid(missing)), None);
            }
        }
        for room in [0, 10_000, 100_000_000] {
            let mut random = Random::new(7);
            for turn in 0..3 {
                match turn {
                    0 => listed.sort_unstable(),
                    1 => listed.reverse(),
                    _ => listed.sort_by_cached_key(|_| random.roll()),
                }
                let mut objects = Objects::new(&packs, room);
                for (at, id) in &listed {
                    let (kind, bytes) = &expected[id];
                    assert_eq!(objects.read(*at), Some((*kind, bytes.as_slice())));
                    assert!(objects.held <= room.max(bytes.len()));
                    assert_eq!(
                        objects.held,
                        objects.kept.iter().map(|k| k.bytes.len()).sum::<usize>()
                    );
                }
            }
        }
        listed.sort_unstable();
        let mut objects = Objects::new(&packs, 10_000);
        for pair in listed.windows(2) {
            let (_, bytes, after) = objects.read_on(pair[0].0).expect("an object");
            if !bytes.is_empty() && pair[0].0.pack() == pair[1].0.pack() {
                assert_eq!(after, Some(pair[1].0));
            }
        }
        for every in [1, 100, 5000, 1 << 30] {
            for (n, pack) in packs.stretches(every).into_iter().enumerate() {
                let first = |stretch: usize| {
                    listed
                        .iter()
                        .map(|(at, _)| *at)
                        .find(|at| at.stretch(every) == (n, stretch))
                };
                if every > 1 || pack.len() < 3000 {
                    let expected: Vec<Option<At>> = (0..pack.len()).map(first).collect();
                    assert_eq!(pack, expected);
                }
            }
        }
        listed
            .iter()
            .map(|(at, _)| packs.entry(*at).expect("an entry").stored)
            .collect()
    }

    fn deltas(stored: &[Stored]) -> usize {
        stored
            .iter()
            .filter(|s| matches!(s, Stored::Delta(_)))
            .count()
    }

    #[test]
    fn every_object_is_read_as_gix_reads_it_however_it_is_packed() {
        let made = history(11, 400);
        let dir = made.path();
        same_as_gix(dir);
        git(dir, &["repack", "-q", "-a", "-d", "-f", "--depth=250"]);
        let by_offset = same_as_gix(dir);
        assert!(deltas(&by_offset) > 200, "{}", deltas(&by_offset));
        git(
            dir,
            &[
                "-c",
                "repack.useDeltaBaseOffset=false",
                "repack",
                "-q",
                "-a",
                "-d",
                "-f",
                "--depth=250",
            ],
        );
        let by_id = same_as_gix(dir);
        assert!(deltas(&by_id) > 200, "{}", deltas(&by_id));
    }

    #[test]
    fn objects_in_several_packs_an_alternate_and_none_are_told_apart() {
        let made = history(12, 60);
        let dir = made.path();
        git(dir, &["repack", "-q", "-a", "-d", "-f"]);
        let shared = tempfile::tempdir().expect("a folder");
        let at = shared.path().join("shared");
        git(
            dir,
            &[
                "clone",
                "-q",
                "--bare",
                "--shared",
                ".",
                at.to_str().expect("a path"),
            ],
        );
        let blob = |text: &str| {
            std::fs::write(shared.path().join("text"), text).expect("written");
            let id = git(&at, &["hash-object", "-w", "../text"]);
            Oid::from_hex(id.trim()).expect("an id")
        };
        let packed = blob("packed on its own\n");
        std::fs::write(shared.path().join("ids"), format!("{packed}\n")).expect("written");
        let ids = std::fs::File::open(shared.path().join("ids")).expect("the ids");
        let done = std::process::Command::new("git")
            .current_dir(&at)
            .args(["pack-objects", "-q", "objects/pack/pack"])
            .stdin(ids)
            .output()
            .expect("git");
        assert!(done.status.success());
        git(&at, &["prune-packed", "-q"]);
        let loose = blob("not in a pack\n");
        let both = same_as_gix(&at);
        assert_eq!(both.len(), same_as_gix(dir).len() + 1);
        git(&at, &["multi-pack-index", "write"]);
        assert_eq!(same_as_gix(&at).len(), both.len());

        let packs = Packs::open(&gix::open(&at).expect("open").into_sync().objects);
        assert!(packs.find(&packed).is_some());
        assert_eq!(packs.find(&loose), None);
    }

    #[test]
    fn a_table_has_the_offset_of_each_id_however_the_ids_lie() {
        let mut random = Random::new(5);
        for (count, heads, spread) in [(0, 1, 1), (1, 1, 1), (3000, 3, 1), (3000, 40, 200)] {
            let mut ids: Vec<[u8; 20]> = (0..count)
                .map(|_| {
                    let mut id = [0u8; 20].map(|_| random.roll() as u8);
                    id[0] = 255;
                    id[1] = 255 - random.below(heads) as u8;
                    id[2] /= spread;
                    id
                })
                .collect();
            ids.sort_unstable();
            let offset = |position: u32| (1 << 40) - 1 - u64::from(position);
            let table = Table::of(count, |n| ids[n as usize].as_slice(), offset);
            for (position, id) in (0..).zip(&ids) {
                let (places, likely) = table.likely(&Oid(*id)).expect("its bucket");
                assert!(likely < places.len());
                assert_eq!(table.offset(&Oid(*id)), Some(offset(position)));
                for byte in [0, 1, 2, 3, 12] {
                    let mut other = *id;
                    other[byte] = other[byte].wrapping_add(1);
                    assert_eq!(table.offset(&Oid(other)), None);
                }
            }
        }
    }

    #[test]
    fn nothing_is_found_where_objects_are_replaced() {
        let made = history(13, 20);
        let dir = made.path();
        let first = git(dir, &["rev-parse", "HEAD"]);
        let second = git(dir, &["rev-parse", "HEAD^"]);
        let open = || Packs::open(&gix::open(dir).expect("open").into_sync().objects);
        assert!(open().objects() > 0);
        git(dir, &["replace", first.trim(), second.trim()]);
        assert_eq!(open().objects(), 0);
    }

    #[test]
    fn every_object_of_the_fixtures_is_read_as_gix_reads_it() {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures");
        let mut seen = 0;
        for entry in std::fs::read_dir(fixtures).expect("the fixtures").flatten() {
            if !entry.path().join(".git").exists() {
                continue;
            }
            let clone = tempfile::tempdir().expect("a folder");
            let from = format!("file://{}", entry.path().display());
            git(clone.path(), &["clone", "-q", "--bare", &from, "clone"]);
            seen += same_as_gix(&clone.path().join("clone")).len();
        }
        assert!(seen > 100, "{seen}");
    }

    #[test]
    fn a_delta_that_breaks_off_or_reaches_past_its_base_makes_nothing() {
        let base = b"the object it was made against";
        let whole = [
            30, 12, 0x90, 4, 5, b'h', b'e', b'l', b'l', b'o', 0x91, 27, 3,
        ];
        let made = Delta::of(&whole).and_then(|d| d.apply(base));
        assert_eq!(made.as_deref(), Some(b"the hellonst".as_slice()));
        for cut in 0..whole.len() {
            assert_eq!(Delta::of(&whole[..cut]).and_then(|d| d.apply(base)), None);
        }
        let mut random = Random::new(3);
        for _ in 0..20_000 {
            let mut broken = whole;
            broken[random.below(whole.len())] = random.roll() as u8;
            if let Some(made) = Delta::of(&broken).and_then(|d| d.apply(base)) {
                assert_eq!(made.len(), usize::from(broken[1]));
            }
        }
        let past = [30, 4, 0x91, 28, 4];
        assert!(Delta::of(&past).and_then(|d| d.apply(base)).is_none());
        let nothing = [30, 0, 0];
        assert!(Delta::of(&nothing).and_then(|d| d.apply(base)).is_none());
    }
}
