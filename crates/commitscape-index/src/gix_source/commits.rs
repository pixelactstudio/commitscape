use std::collections::HashSet;
use std::ops::Range;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use commitscape_core::{CommitKind, Oid, NO_PARENT};
use foldhash::HashMap;
use gix::bstr::ByteSlice;
use gix::objs::{CommitRef, FindExt};
use xxhash_rust::xxh3::xxh3_64;

use super::objects::{At, Kind, Objects, Packs};
use super::{GixError, GixRepo};
use crate::hash_index::HashIndex;
use crate::message;
use crate::source::Indexed;
use crate::threads::{of_each, on_each, threads};

const STRETCH: u64 = 64 * 1024;

const LONGEST_RUN: usize = 1024;

const MANY_STRETCHES: usize = 64;

const COMMITS_A_STRETCH: usize = 128;

const READ_BYTES: usize = 4 * 1024 * 1024;

const UNSEEN: u32 = u32::MAX - 1;

const NOT_READ: u32 = u32::MAX;

const NOT_WALKED: u32 = NO_PARENT;

#[derive(Debug, PartialEq, Eq)]
struct Written<'t> {
    tree: Oid,
    name: &'t [u8],
    email: &'t [u8],
    author_time: i64,
    author_offset: i32,
    time: i64,
    message: &'t [u8],
}

impl<'t> Written<'t> {
    fn of(text: &'t [u8], parents: &mut Vec<Oid>) -> Result<Written<'t>, gix::Error> {
        match Self::plain(text, parents) {
            Some(written) => Ok(written),
            None => Self::through_gix(text, parents),
        }
    }

    fn plain(text: &'t [u8], parents: &mut Vec<Oid>) -> Option<Written<'t>> {
        parents.clear();
        let mut left = text;
        let tree = id_of(header(&mut left, b"tree ")?)?;
        while left.starts_with(b"parent ") {
            parents.push(id_of(header(&mut left, b"parent ")?)?);
        }
        let (name, email, author_time, author_offset) = person(header(&mut left, b"author ")?)?;
        let (_, _, time, _) = person(header(&mut left, b"committer ")?)?;
        if left.starts_with(b"encoding ") {
            header(&mut left, b"encoding ")?;
        }
        let mut goes_on = false;
        while !left.starts_with(b"\n") {
            let line = header(&mut left, b"")?;
            if line.find_byte(b' ')? == 0 && !goes_on {
                return None;
            }
            goes_on = true;
        }
        Some(Written {
            tree,
            name: trimmed(name.strip_suffix(b" ").unwrap_or(name)),
            email: trimmed(email),
            author_time,
            author_offset,
            time,
            message: left.get(1..)?,
        })
    }

    fn through_gix(text: &'t [u8], parents: &mut Vec<Oid>) -> Result<Written<'t>, gix::Error> {
        let commit = CommitRef::from_bytes(text, gix::hash::Kind::Sha1)?;
        let author = commit.author()?;
        let time = commit.time()?.seconds;
        let written = author.time().unwrap_or(gix::date::Time {
            seconds: time,
            offset: 0,
        });
        let oid = |id: gix::ObjectId| Oid::from_bytes(id.as_bytes()).unwrap_or(Oid::ZERO);
        parents.clear();
        parents.extend(commit.parents().map(oid));
        Ok(Written {
            tree: oid(commit.tree()),
            name: author.name,
            email: author.email,
            author_time: written.seconds,
            author_offset: written.offset,
            time,
            message: commit.message,
        })
    }
}

fn header<'t>(left: &mut &'t [u8], name: &[u8]) -> Option<&'t [u8]> {
    let named = left.strip_prefix(name)?;
    let end = named.find_byte(b'\n')?;
    *left = named.get(end + 1..)?;
    named.get(..end)
}

fn id_of(hex: &[u8]) -> Option<Oid> {
    let hex: &[u8; 40] = hex.try_into().ok()?;
    if !hex.iter().fold(true, |all, b| all & b.is_ascii_hexdigit()) {
        return None;
    }
    let mut id = [0u8; 20];
    for (byte, pair) in id.iter_mut().zip(hex.as_chunks::<2>().0) {
        let [high, low] = pair.map(|b| (b & 0xf) + (b >> 6) * 9);
        *byte = (high << 4) | low;
    }
    Some(Oid(id))
}

fn person(line: &[u8]) -> Option<(&[u8], &[u8], i64, i32)> {
    let open = line.find_byte(b'<')?;
    let close = line.find_byte(b'>')?;
    let email = line.get(open + 1..close)?;
    let time = line.get(close + 1..)?.strip_prefix(b" ")?;
    let (seconds, zone) = time.split_at_checked(time.len().checked_sub(6)?)?;
    let [b' ', sign, zone @ ..] = zone else {
        return None;
    };
    let digits = |text: &[u8]| {
        text.iter().try_fold(0i64, |n, b| {
            b.is_ascii_digit().then(|| n * 10 + i64::from(b - b'0'))
        })
    };
    if email.starts_with(b"<") || seconds.is_empty() || seconds.len() > 18 {
        return None;
    }
    let zone = digits(zone)? as i32;
    let offset = (zone / 100) * 3600 + (zone % 100) * 60;
    let offset = match sign {
        b'+' => offset,
        b'-' => -offset,
        _ => return None,
    };
    Some((line.get(..open)?, email, digits(seconds)?, offset))
}

fn trimmed(text: &[u8]) -> &[u8] {
    match (text.first(), text.last()) {
        (Some(b'!'..=b'~'), Some(b'!'..=b'~')) => text,
        _ => text.trim(),
    }
}

type Person = (Box<[u8]>, Box<[u8]>);

/// The names and addresses commits are signed with, each numbered when it was first met.
#[derive(Default)]
pub(super) struct People {
    list: Vec<Person>,
    numbers: HashIndex,
}

impl People {
    fn number(&mut self, name: &[u8], email: &[u8]) -> u32 {
        let hash = xxh3_64(name).rotate_left(23) ^ xxh3_64(email);
        let list = &self.list;
        let known = self.numbers.get(hash, |n| {
            list.get(n as usize)
                .is_some_and(|(a, b)| **a == *name && **b == *email)
        });
        known.unwrap_or_else(|| {
            let number = self.list.len() as u32;
            self.list.push((name.into(), email.into()));
            self.numbers.insert(hash, number);
            number
        })
    }

    pub fn get(&self, number: u32) -> (&[u8], &[u8]) {
        match self.list.get(number as usize) {
            Some((name, email)) => (name, email),
            None => (&[], &[]),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Part {
    from: u32,
    len: u32,
}

impl Part {
    fn of<T>(list: &[T], from: usize) -> Part {
        Part {
            from: from as u32,
            len: (list.len() - from) as u32,
        }
    }

    fn range(self) -> Range<usize> {
        self.from as usize..self.from as usize + self.len as usize
    }
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Commit {
    pub id: Oid,
    pub tree: Oid,
    pub time: i64,
    pub author: u32,
    pub author_time: i64,
    pub author_offset: i32,
    pub kind: CommitKind,
    parents: Part,
    subject: Part,
    co_authors: Part,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Place {
    piece: u32,
    n: u32,
}

const PASSED_OVER: Place = Place {
    piece: u32::MAX,
    n: u32::MAX,
};

#[derive(Debug, Clone, Copy)]
enum Named {
    Read(Place),
    Packed(At),
    NotPacked,
}

/// A parent as its child names it.
#[derive(Debug, Clone, Copy)]
pub(super) struct Parent {
    pub id: Oid,
    named: Named,
}

#[derive(Default)]
struct Piece {
    reader: u32,
    commits: Vec<Commit>,
    walked: Vec<u32>,
    parents: Vec<Parent>,
    subjects: Vec<u8>,
    co_authors: Vec<u32>,
}

#[derive(Default)]
struct Reader {
    people: People,
    parents: Vec<Oid>,
}

impl Reader {
    fn keep(&mut self, text: &[u8], piece: &mut Piece) -> Result<(), gix::Error> {
        let written = Written::of(text, &mut self.parents)?;
        let (parents, subject, co_authors) = (
            piece.parents.len(),
            piece.subjects.len(),
            piece.co_authors.len(),
        );
        piece.parents.extend(self.parents.iter().map(|id| Parent {
            id: *id,
            named: Named::NotPacked,
        }));
        message::on_subject(written.message, |s| {
            piece.subjects.extend_from_slice(s.as_bytes());
        });
        for (name, email) in message::co_authors_of(written.message) {
            piece.co_authors.push(self.people.number(&name, &email));
        }
        piece.commits.push(Commit {
            id: Oid::ZERO,
            tree: written.tree,
            time: written.time,
            author: self.people.number(written.name, written.email),
            author_time: written.author_time,
            author_offset: written.author_offset,
            kind: message::kind_of(written.message),
            parents: Part::of(&piece.parents, parents),
            subject: Part::of(&piece.subjects, subject),
            co_authors: Part::of(&piece.co_authors, co_authors),
        });
        piece.walked.push(UNSEEN);
        Ok(())
    }
}

struct Entries {
    before: Vec<usize>,
    firsts: Vec<Option<At>>,
    piece_of: Vec<u32>,
    of_piece: Vec<Vec<At>>,
}

impl Entries {
    fn new() -> Entries {
        Entries {
            before: Vec::new(),
            firsts: Vec::new(),
            piece_of: Vec::new(),
            of_piece: vec![Vec::new()],
        }
    }

    fn learn(&mut self, packs: &Packs) {
        for firsts in packs.stretches(STRETCH) {
            self.before.push(self.firsts.len());
            self.firsts.extend(firsts);
        }
        self.piece_of = vec![NOT_READ; self.firsts.len()];
    }

    fn stretch(&self, at: At) -> Option<usize> {
        let (pack, stretch) = at.stretch(STRETCH);
        Some(self.before.get(pack)? + stretch)
    }

    fn place(&self, at: At) -> Option<Place> {
        let piece = *self.piece_of.get(self.stretch(at)?)?;
        let n = self.of_piece.get(piece as usize)?.binary_search(&at).ok()?;
        Some(Place { piece, n: n as u32 })
    }
}

/// The commits a walk hands over, in its order, and what each says.
pub(super) struct History {
    entries: Entries,
    pieces: Vec<Piece>,
    people: Vec<People>,
    apart: HashMap<Oid, Place>,
    order: Vec<Place>,
    parents: Vec<u32>,
    ends: Vec<u32>,
}

impl History {
    /// Reads every commit the tips reach that is not indexed yet, in the order gix walks them: breadth first, each commit's parents in the order it names them, and nothing before a shallow commit. The first `few` are read one by one, and from there on the stretches of a pack that come next, on several threads.
    pub fn read(
        source: &GixRepo,
        tips: &[Oid],
        indexed: &dyn Indexed,
        few: usize,
    ) -> Result<History, GixError> {
        let packs = source.packs();
        let shallow: HashSet<Oid> =
            match git_ctx!(source.repo.shallow_commits(), "reading the shallow file")? {
                Some(commits) => commits
                    .iter()
                    .filter_map(|id| Oid::from_bytes(id.as_bytes()))
                    .collect(),
                None => HashSet::new(),
            };
        let mut walk = Walk {
            source,
            packs,
            indexed,
            few,
            buf: Vec::new(),
            run: 1,
            alone: Vec::new(),
            readers: (0..threads(usize::MAX))
                .map(|_| Mutex::new((Objects::new(packs, READ_BYTES), Reader::default())))
                .collect(),
            history: History {
                entries: Entries::new(),
                pieces: vec![Piece::default()],
                people: Vec::new(),
                apart: HashMap::default(),
                order: Vec::new(),
                parents: Vec::new(),
                ends: Vec::new(),
            },
        };
        walk.follow(tips, &shallow)?;
        let Walk {
            mut history,
            readers,
            ..
        } = walk;
        history.people = readers
            .into_iter()
            .filter_map(|r| r.into_inner().ok())
            .map(|(_, reader)| reader.people)
            .collect();
        Ok(history)
    }

    pub fn len(&self) -> usize {
        self.order.len()
    }

    pub fn commit(&self, walked: usize) -> Option<Walked<'_>> {
        let place = *self.order.get(walked)?;
        let piece = self.pieces.get(place.piece as usize)?;
        let commit = piece.commits.get(place.n as usize)?;
        Some(Walked {
            commit,
            piece,
            people: self.people.get(piece.reader as usize)?,
        })
    }

    /// The places in the walk of a commit's parents.
    pub fn parents(&self, walked: usize) -> &[u32] {
        let from = match walked.checked_sub(1) {
            Some(before) => self.ends.get(before).copied().unwrap_or(0),
            None => 0,
        };
        let to = self.ends.get(walked).copied().unwrap_or(from);
        self.parents
            .get(from as usize..to as usize)
            .unwrap_or_default()
    }

    /// What a parent says, whether the walk hands it over or not; None when the repository does not hold it.
    pub fn parent(&self, parent: &Parent) -> Option<&Commit> {
        let place = self.place(parent.id, parent.named)?;
        let piece = self.pieces.get(place.piece as usize)?;
        piece.commits.get(place.n as usize)
    }

    fn place(&self, id: Oid, named: Named) -> Option<Place> {
        let read = match named {
            Named::Read(place) => return Some(place),
            Named::Packed(at) => self.entries.place(at),
            Named::NotPacked => None,
        };
        read.or_else(|| self.apart.get(&id).copied())
    }

    /// The commits between two places in the walk, by place, each after its children among them and each line of history in one run: neighbours are then near in what they hold. Those that are their own ancestors, which only replaced objects make, come last.
    pub fn line_by_line(&self, window: Range<usize>) -> Vec<u32> {
        let within = |walked: u32| {
            let walked = walked as usize;
            window.contains(&walked).then(|| walked - window.start)
        };
        let mut children = vec![0u32; window.len()];
        for walked in window.clone() {
            for parent in self.parents(walked).iter().filter_map(|&p| within(p)) {
                if let Some(n) = children.get_mut(parent) {
                    *n += 1;
                }
            }
        }
        let mut ready: Vec<u32> = window
            .clone()
            .zip(&children)
            .filter(|(_, n)| **n == 0)
            .map(|(walked, _)| walked as u32)
            .collect();
        ready.reverse();
        let mut out = Vec::with_capacity(window.len());
        while let Some(walked) = ready.pop() {
            out.push(walked);
            for &parent in self.parents(walked as usize) {
                if let Some(n) = within(parent).and_then(|p| children.get_mut(p)) {
                    *n -= 1;
                    if *n == 0 {
                        ready.push(parent);
                    }
                }
            }
        }
        if out.len() < window.len() {
            let left = window.zip(&children).filter(|(_, n)| **n > 0);
            out.extend(left.map(|(walked, _)| walked as u32));
        }
        out
    }
}

/// One commit of a walk with all it says.
#[derive(Clone, Copy)]
pub(super) struct Walked<'h> {
    pub commit: &'h Commit,
    piece: &'h Piece,
    people: &'h People,
}

impl<'h> Walked<'h> {
    /// Which of the readers read it: the numbers of its people are that one's.
    pub fn reader(&self) -> u32 {
        self.piece.reader
    }

    pub fn author(&self) -> (&'h [u8], &'h [u8]) {
        self.people.get(self.commit.author)
    }

    pub fn subject(&self) -> &'h str {
        self.piece
            .subjects
            .get(self.commit.subject.range())
            .and_then(|s| std::str::from_utf8(s).ok())
            .unwrap_or_default()
    }

    pub fn co_authors(&self) -> &'h [u32] {
        self.piece
            .co_authors
            .get(self.commit.co_authors.range())
            .unwrap_or_default()
    }

    pub fn person(&self, number: u32) -> (&'h [u8], &'h [u8]) {
        self.people.get(number)
    }

    pub fn parents(&self) -> &'h [Parent] {
        self.piece
            .parents
            .get(self.commit.parents.range())
            .unwrap_or_default()
    }
}

struct Walk<'s> {
    source: &'s GixRepo,
    packs: &'s Packs,
    indexed: &'s dyn Indexed,
    few: usize,
    buf: Vec<u8>,
    run: usize,
    alone: Vec<(At, Place)>,
    readers: Vec<Mutex<(Objects<'s>, Reader)>>,
    history: History,
}

impl Walk<'_> {
    fn follow(&mut self, tips: &[Oid], shallow: &HashSet<Oid>) -> Result<(), GixError> {
        for tip in tips {
            let at = self.packs.find(tip);
            self.visit(*tip, at.map_or(Named::NotPacked, Named::Packed))?;
        }
        let mut next = 0;
        while let Some(&place) = self.history.order.get(next) {
            next += 1;
            let commit = self.commit(place).map(|c| (c.id, c.parents.range()));
            let (id, parents) = commit.unwrap_or((Oid::ZERO, 0..0));
            let cut = !shallow.is_empty() && shallow.contains(&id);
            for n in parents {
                let piece = self.history.pieces.get(place.piece as usize);
                let parent = piece.and_then(|p| p.parents.get(n)).copied();
                let walked = match parent {
                    Some(parent) if !cut => self.visit(parent.id, parent.named)?,
                    _ => NOT_WALKED,
                };
                if let Some(parent) = parent.filter(|_| walked == NOT_WALKED) {
                    self.learn(parent);
                }
                self.history.parents.push(walked);
            }
            self.history.ends.push(self.history.parents.len() as u32);
        }
        Ok(())
    }

    fn visit(&mut self, id: Oid, named: Named) -> Result<u32, GixError> {
        let read = self.history.place(id, named);
        if read == Some(PASSED_OVER) {
            return Ok(NOT_WALKED);
        }
        if let Some(walked) = read.and_then(|place| self.walked(place)) {
            if *walked != UNSEEN {
                return Ok(*walked);
            }
        }
        if self.indexed.contains(&id) {
            match read.and_then(|place| self.walked(place)) {
                Some(walked) => *walked = NOT_WALKED,
                None => {
                    self.history.apart.insert(id, PASSED_OVER);
                }
            }
            return Ok(NOT_WALKED);
        }
        let place = match read {
            Some(place) => place,
            None => self.read(id, named)?,
        };
        let number = self.history.order.len() as u32;
        self.history.order.push(place);
        if let Some(walked) = self.walked(place) {
            *walked = number;
        }
        if let Some(commit) = self.commit(place) {
            commit.id = id;
        }
        Ok(number)
    }

    fn walked(&mut self, place: Place) -> Option<&mut u32> {
        let piece = self.history.pieces.get_mut(place.piece as usize)?;
        piece.walked.get_mut(place.n as usize)
    }

    fn commit(&mut self, place: Place) -> Option<&mut Commit> {
        let piece = self.history.pieces.get_mut(place.piece as usize)?;
        piece.commits.get_mut(place.n as usize)
    }

    fn read(&mut self, id: Oid, named: Named) -> Result<Place, GixError> {
        if self.history.order.len() >= self.few && self.history.entries.before.is_empty() {
            self.history.entries.learn(self.packs);
        }
        if let Named::Packed(at) = named {
            let entries = &self.history.entries;
            let stretch = entries.stretch(at);
            if let Some(stretch) = stretch.filter(|&s| entries.piece_of.get(s) == Some(&NOT_READ)) {
                self.read_ahead(stretch);
                if let Some(place) = self.history.entries.place(at) {
                    return Ok(place);
                }
            }
        }
        let place = self.read_one(id, named)?;
        self.history.apart.insert(id, place);
        Ok(place)
    }

    fn read_ahead(&mut self, from: usize) {
        let is_first = self.few == 0;
        if self.run >= MANY_STRETCHES && (is_first || self.packs.is_many(self.history.len())) {
            self.packs.ready_for_many();
        }
        let entries = &self.history.entries;
        let end = entries
            .before
            .iter()
            .copied()
            .find(|&before| before > from)
            .unwrap_or(entries.firsts.len());
        let firsts: Vec<(usize, At)> = (from..end)
            .zip(entries.firsts.get(from..end).unwrap_or_default())
            .filter_map(|(n, at)| Some((n, (*at)?)))
            .take(self.run + 1)
            .collect();
        let jobs: Vec<(usize, At, Option<At>)> = firsts
            .iter()
            .enumerate()
            .take(self.run)
            .filter(|(_, (n, _))| entries.piece_of.get(*n) == Some(&NOT_READ))
            .map(|(i, &(n, at))| (n, at, firsts.get(i + 1).map(|(_, next)| *next)))
            .collect();

        let next = AtomicUsize::new(0);
        let ended = AtomicBool::new(false);
        let (packs, readers) = (self.packs, &self.readers);
        let read = on_each(threads(jobs.len()), |number| {
            let mut read = Vec::new();
            let Some(Ok(mut reader)) = readers.get(number).map(|r| r.lock()) else {
                return read;
            };
            let (objects, reader) = &mut *reader;
            while let Some(&(stretch, from, to)) = jobs.get(next.fetch_add(1, Ordering::Relaxed)) {
                if ended.load(Ordering::Relaxed) {
                    break;
                }
                let mut piece = Piece {
                    reader: number as u32,
                    ..Piece::default()
                };
                let mut entries = Vec::new();
                if !piece.fill(packs, objects, reader, &mut entries, from, to) {
                    ended.store(true, Ordering::Relaxed);
                }
                read.push((stretch, piece, entries));
            }
            read
        });

        let first_new = self.history.pieces.len();
        for (stretch, piece, entries) in read.into_iter().flatten() {
            if let Some(slot) = self.history.entries.piece_of.get_mut(stretch) {
                *slot = self.history.pieces.len() as u32;
            }
            self.history.pieces.push(piece);
            self.history.entries.of_piece.push(entries);
        }
        for (at, place) in std::mem::take(&mut self.alone) {
            let Some(again) = self.history.entries.place(at) else {
                self.alone.push((at, place));
                continue;
            };
            let number = self.walked(place).copied();
            if let (Some(walked), Some(number)) = (self.walked(again), number) {
                *walked = number;
            }
        }
        let found = self
            .history
            .pieces
            .iter()
            .skip(first_new)
            .any(|p| !p.commits.is_empty());
        let most = match self.few {
            0 => LONGEST_RUN,
            _ => (self.history.order.len() / COMMITS_A_STRETCH).clamp(1, LONGEST_RUN),
        };
        self.run = if found { (self.run * 2).min(most) } else { 1 };

        let entries = &self.history.entries;
        let new: Vec<&mut Piece> = self.history.pieces.iter_mut().skip(first_new).collect();
        of_each(new, |piece| {
            for parent in &mut piece.parents {
                if let Named::Packed(at) = parent.named {
                    if let Some(place) = entries.place(at) {
                        parent.named = Named::Read(place);
                    }
                }
            }
        });
    }

    fn learn(&mut self, parent: Parent) {
        if self.history.parent(&parent).is_none() {
            if let Ok(place) = self.read_one(parent.id, parent.named) {
                self.history.apart.insert(parent.id, place);
            }
        }
    }

    fn read_one(&mut self, id: Oid, named: Named) -> Result<Place, GixError> {
        let reader = self.readers.first_mut().and_then(|r| r.get_mut().ok());
        let (Some((objects, reader)), Some(piece)) = (reader, self.history.pieces.first_mut())
        else {
            return Ok(PASSED_OVER);
        };
        let packed = match named {
            Named::Packed(at) => objects.read(at),
            _ => None,
        };
        let text = match packed {
            Some((Kind::Commit, text)) => text,
            _ => {
                let id = GixRepo::to_gix(id).ok_or(GixError::UnsupportedHash)?;
                git_ctx!(
                    self.source.repo.objects.find(&id, &mut self.buf),
                    "walking history"
                )?
                .data
            }
        };
        let first = piece.parents.len();
        git_ctx!(reader.keep(text, piece), "reading a commit")?;
        piece.find_parents(self.packs, first);
        let place = Place {
            piece: 0,
            n: piece.commits.len() as u32 - 1,
        };
        if let Named::Packed(at) = named {
            self.alone.push((at, place));
        }
        Ok(place)
    }
}

impl Piece {
    fn fill(
        &mut self,
        packs: &Packs,
        objects: &mut Objects<'_>,
        reader: &mut Reader,
        entries: &mut Vec<At>,
        from: At,
        to: Option<At>,
    ) -> bool {
        let mut next = Some(from);
        let mut goes_on = true;
        while let Some(at) = next.filter(|at| goes_on && to.is_none_or(|to| *at < to)) {
            match objects.read_on(at) {
                Some((Kind::Commit, text, after)) => {
                    if reader.keep(text, self).is_ok() {
                        entries.push(at);
                    }
                    next = after;
                }
                _ => goes_on = false,
            }
        }
        self.find_parents(packs, 0);
        goes_on
    }

    fn find_parents(&mut self, packs: &Packs, from: usize) {
        let parents = self.parents.get_mut(from..).unwrap_or_default();
        let ids: Vec<Oid> = parents.iter().map(|parent| parent.id).collect();
        let mut found = Vec::with_capacity(ids.len());
        packs.find_all(&ids, &mut found);
        for (parent, at) in parents.iter_mut().zip(found) {
            parent.named = at.map_or(Named::NotPacked, Named::Packed);
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

    use super::*;

    const TREE: &str = "tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904\n";
    const PARENT: &str = "parent adcc5f3bdc1a3c205141996ba01404b6e4b27310\n";
    const PEOPLE: &str = "author Ada <ada@example.com> 1704067200 +0530\ncommitter Bob <bob@example.com> 1704067300 -0800\n";

    fn both(text: &[u8]) -> (bool, Option<Vec<Oid>>) {
        let (mut plainly, mut through) = (Vec::new(), Vec::new());
        let plain = Written::plain(text, &mut plainly);
        let gix = Written::through_gix(text, &mut through).ok();
        if plain.is_some() {
            assert_eq!(plain, gix, "{}", String::from_utf8_lossy(text));
            assert_eq!(plainly, through);
        }
        (plain.is_some(), gix.map(|_| through))
    }

    #[test]
    fn a_commit_is_read_as_gix_reads_it() {
        let plain = [
            format!("{TREE}{PEOPLE}\n"),
            format!("{TREE}{PEOPLE}\nfix: the walk\n\nbody\n"),
            format!("{TREE}{PARENT}{PEOPLE}\nmessage"),
            format!("{TREE}{PARENT}{PARENT}{PARENT}{PEOPLE}encoding ISO-8859-1\n\n\n\nmessage"),
            format!("{TREE}{PEOPLE}gpgsig -----BEGIN\n \n abc\n -----END\nother x\n\nmessage"),
            format!("{TREE}{PEOPLE}mergetag object 1\n tag v1\n \n message\n\nreal message"),
            format!("{TREE}author  <> 0 +0000\ncommitter <a@b> 000123 -0000\n\n"),
            format!("{TREE}author \u{a0}J\u{f6}rg\u{3000} < j@x\t> 1 +9999\ncommitter A  <b> 5 -1245\n\nm"),
            format!("{TREE}author a<b<c> 1 +0000\ncommitter A <> 5 +0000\n\nm"),
            format!("{TREE}author ADCC <ADCC> 1 +0000\ncommitter A <> 5 +0000\n\nm")
                .replace("4b825dc", "4B825DC"),
        ];
        for text in &plain {
            let (plain, gix) = both(text.as_bytes());
            assert!(plain && gix.is_some(), "{text}");
        }
        let odd = [
            format!("{TREE}author Ada <ada> 1704067200\ncommitter Bob <bob>\n\nm"),
            format!("{TREE}author Ada <<ada>> 1 +0000\ncommitter Bob <bob> 1 +0000\n\nm"),
            format!("{TREE}author Ada <ada> 1 +0000\ncommitter Bob <b>ob> 1 +0000\n\nm"),
            format!("{TREE}author Ada <ada> -5 +0000\ncommitter Bob <bob> 1 +000\n\nm"),
            format!("{TREE}author Ada <ada> 99999999999999999999 +0000\ncommitter Bob <bob> 1 +0000\n\nm"),
            format!("{TREE}author Ada <ada>  1  +0000\ncommitter Bob <bob> 1 +000030\n\nm"),
        ];
        for text in &odd {
            let (plain, gix) = both(text.as_bytes());
            assert!(!plain && gix.is_some(), "{text}");
        }
        let broken = [
            String::new(),
            format!("{TREE}{PEOPLE}"),
            format!("{TREE}{PEOPLE}encoding\n\nm"),
            format!("{TREE}{PEOPLE} x\n\nm"),
            format!("{TREE}{PEOPLE}encoding x\n y\n\nm"),
            format!("{TREE}author Ada <ada> x\ncommitter Bob <bob> 1 +0000\n\nm"),
            format!("{PEOPLE}\nm"),
            format!("{TREE}parent abc\n{PEOPLE}\nm"),
            format!("{TREE}author Ada ada 1 +0000\ncommitter Bob <bob> 1 +0000\n\nm"),
        ];
        for text in &broken {
            assert_eq!(both(text.as_bytes()), (false, None), "{text}");
        }
        let whole = plain[4].as_bytes();
        for cut in 0..whole.len() {
            both(&whole[..cut]);
            let mut changed = whole.to_vec();
            for byte in [b' ', b'\n', b'<', b'>', b'0', b'x', 0xff] {
                changed[cut] = byte;
                both(&changed);
            }
        }
    }

    #[test]
    fn the_same_person_has_one_number() {
        let mut people = People::default();
        let ada = people.number(b"Ada", b"ada@example.com");
        let other = people.number(b"Adaada", b"@example.com");
        assert_ne!(ada, other);
        assert_eq!(people.number(b"Ada", b"ada@example.com"), ada);
        assert_eq!(
            people.get(other),
            (b"Adaada".as_slice(), b"@example.com".as_slice())
        );
    }
}
