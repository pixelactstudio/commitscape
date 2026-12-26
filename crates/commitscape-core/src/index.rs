use serde::{Deserialize, Serialize};

use crate::aside::Aside;
use crate::column::Column;
use crate::{AuthorId, FileId, Oid, PathId, SignatureId};

pub const SCHEMA_VERSION: u32 = 14;

pub const SUBJECT_CAP: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum ChangeKind {
    Added = 0,
    Modified = 1,
    Deleted = 2,
    Renamed = 3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LineDelta {
    pub added: u32,
    pub removed: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(into = "WireChange", from = "WireChange")]
#[repr(C)]
pub struct FileChange {
    pub file: FileId,
    pub kind: ChangeKind,
    counted: u8,
    added: u32,
    removed: u32,
}

#[derive(Serialize, Deserialize)]
struct WireChange {
    file: FileId,
    kind: ChangeKind,
    lines: Option<LineDelta>,
}

impl From<FileChange> for WireChange {
    fn from(c: FileChange) -> Self {
        WireChange {
            file: c.file,
            kind: c.kind,
            lines: c.lines(),
        }
    }
}

impl From<WireChange> for FileChange {
    fn from(w: WireChange) -> Self {
        FileChange::new(w.file, w.kind, w.lines)
    }
}

impl FileChange {
    pub const COUNTED_AT: usize = std::mem::offset_of!(FileChange, counted);
    pub const ADDED_AT: usize = std::mem::offset_of!(FileChange, added);
    pub const REMOVED_AT: usize = std::mem::offset_of!(FileChange, removed);

    pub fn new(file: FileId, kind: ChangeKind, lines: Option<LineDelta>) -> FileChange {
        let mut c = FileChange {
            file,
            kind,
            counted: 0,
            added: 0,
            removed: 0,
        };
        c.set_lines(lines);
        c
    }

    #[inline]
    pub fn lines(&self) -> Option<LineDelta> {
        (self.counted != 0).then_some(LineDelta {
            added: self.added,
            removed: self.removed,
        })
    }

    pub fn set_lines(&mut self, lines: Option<LineDelta>) {
        let (counted, added, removed) = match lines {
            Some(d) => (1, d.added, d.removed),
            None => (0, 0, 0),
        };
        self.counted = counted;
        self.added = added;
        self.removed = removed;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(C)]
pub struct CommitMeta {
    pub id: Oid,
    pub time: i64,
    pub signature: SignatureId,
    pub flags: CommitFlags,
    pub changes_start: u32,
    pub changes_len: u32,
    pub offset_minutes: i16,
    pub author_delta: i32,
    pub kind: CommitKind,
    pub subject_start: u32,
    pub subject_len: u8,
}

impl CommitMeta {
    #[inline]
    pub fn author_clock(&self) -> i64 {
        self.time + i64::from(self.author_delta) + i64::from(self.offset_minutes) * 60
    }

    #[inline]
    pub fn landed_clock(&self) -> i64 {
        self.time + i64::from(self.offset_minutes) * 60
    }

    #[inline]
    pub fn changes(&self) -> std::ops::Range<usize> {
        let start = self.changes_start as usize;
        start..start + self.changes_len as usize
    }

    pub fn subject(&self) -> std::ops::Range<usize> {
        let start = self.subject_start as usize;
        start..start + self.subject_len as usize
    }

    #[inline]
    pub fn is_merge(&self) -> bool {
        self.flags.contains(CommitFlags::MERGE)
    }
}

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[serde(rename_all = "lowercase")]
#[repr(u8)]
pub enum CommitKind {
    Feature,
    Fix,
    Docs,
    Refactor,
    Test,
    Performance,
    Style,
    Build,
    Chore,
    Revert,
    #[default]
    Other,
}

impl CommitKind {
    pub const EVERY: [CommitKind; 11] = [
        CommitKind::Feature,
        CommitKind::Fix,
        CommitKind::Docs,
        CommitKind::Refactor,
        CommitKind::Test,
        CommitKind::Performance,
        CommitKind::Style,
        CommitKind::Build,
        CommitKind::Chore,
        CommitKind::Revert,
        CommitKind::Other,
    ];

    pub fn label(self) -> &'static str {
        match self {
            CommitKind::Feature => "features",
            CommitKind::Fix => "fixes",
            CommitKind::Docs => "docs",
            CommitKind::Refactor => "refactors",
            CommitKind::Test => "tests",
            CommitKind::Performance => "performance",
            CommitKind::Style => "style",
            CommitKind::Build => "build and CI",
            CommitKind::Chore => "chores",
            CommitKind::Revert => "reverts",
            CommitKind::Other => "other",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(transparent)]
pub struct CommitFlags(pub u8);

impl CommitFlags {
    pub const EMPTY: CommitFlags = CommitFlags(0);
    pub const MERGE: CommitFlags = CommitFlags(1 << 0);
    pub const BLAME_IGNORED: CommitFlags = CommitFlags(1 << 1);
    pub const BULK: CommitFlags = CommitFlags(1 << 2);

    #[inline]
    pub fn contains(self, other: CommitFlags) -> bool {
        self.0 & other.0 == other.0
    }

    #[inline]
    pub fn with(self, other: CommitFlags) -> CommitFlags {
        CommitFlags(self.0 | other.0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum FileClass {
    Source,
    Prose,
    Generated,
    Vendored,
    Binary,
    Symlink,
}

impl FileClass {
    pub const EVERY: [FileClass; 6] = [
        FileClass::Source,
        FileClass::Prose,
        FileClass::Generated,
        FileClass::Vendored,
        FileClass::Binary,
        FileClass::Symlink,
    ];

    #[inline]
    pub fn is_rankable(self) -> bool {
        matches!(self, FileClass::Source | FileClass::Prose)
    }

    #[inline]
    pub fn is_code(self) -> bool {
        matches!(self, FileClass::Source)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[repr(C)]
pub struct HeadFile {
    pub file: FileId,
    pub path: PathId,
    pub blob: Oid,
    pub bytes: u64,
    pub loc: u32,
    pub indent_levels: u32,
    pub indent_mean: f32,
    pub indent_stddev: f32,
    pub class: FileClass,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(C)]
pub struct FileHistory {
    pub first_seen: i64,
    pub last_touched: i64,
}

impl FileHistory {
    pub fn touched(self, time: i64) -> FileHistory {
        FileHistory {
            first_seen: self.first_seen.min(time),
            last_touched: self.last_touched.max(time),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Signature {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Author {
    pub name: String,
    pub email: String,
    pub signatures: Vec<SignatureId>,
    pub traits: PersonTraits,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(transparent)]
pub struct PersonTraits(pub u8);

impl PersonTraits {
    pub const SAME_NAME: PersonTraits = PersonTraits(1 << 0);
    pub const SAME_ACCOUNT: PersonTraits = PersonTraits(1 << 1);
    pub const BOT: PersonTraits = PersonTraits(1 << 2);
    pub const KEPT_APART: PersonTraits = PersonTraits(1 << 3);
    pub const SAME_LOGIN: PersonTraits = PersonTraits(1 << 4);

    #[inline]
    pub fn contains(self, other: PersonTraits) -> bool {
        self.0 & other.0 == other.0
    }

    #[inline]
    pub fn with(self, other: PersonTraits) -> PersonTraits {
        PersonTraits(self.0 | other.0)
    }

    pub fn merged(self) -> bool {
        self.0 & (Self::SAME_NAME.0 | Self::SAME_ACCOUNT.0 | Self::SAME_LOGIN.0) != 0
    }

    pub fn is_bot(self) -> bool {
        self.contains(Self::BOT)
    }
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthorTable {
    pub signature_names: Packed,
    pub signature_emails: Packed,
    pub used: Column<u32>,
    pub person_of: Column<AuthorId>,
    pub author_names: Packed,
    pub author_emails: Packed,
    pub members: Column<SignatureId>,
    pub member_ends: Column<u32>,
    pub traits: Column<PersonTraits>,
    pub suspected_duplicates: Vec<Vec<AuthorId>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SignatureRef<'a> {
    pub name: &'a str,
    pub email: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuthorRef<'a> {
    pub name: &'a str,
    pub email: &'a str,
    pub signatures: &'a [SignatureId],
    pub traits: PersonTraits,
}

impl AuthorTable {
    pub fn new(
        signatures: Vec<Signature>,
        used: Vec<u32>,
        person_of: Vec<AuthorId>,
        authors: Vec<Author>,
        suspected_duplicates: Vec<Vec<AuthorId>>,
    ) -> Self {
        debug_assert_eq!(signatures.len(), person_of.len());
        debug_assert_eq!(signatures.len(), used.len());
        debug_assert!(person_of.iter().all(|a| a.idx() < authors.len()));
        let mut t = AuthorTable {
            used: used.into(),
            person_of: person_of.into(),
            suspected_duplicates,
            ..AuthorTable::default()
        };
        for s in &signatures {
            t.signature_names.push(s.name.as_bytes());
            t.signature_emails.push(s.email.as_bytes());
        }
        for a in &authors {
            t.author_names.push(a.name.as_bytes());
            t.author_emails.push(a.email.as_bytes());
            t.members.vec_mut().extend_from_slice(&a.signatures);
            let end = t.members.len() as u32;
            t.member_ends.push(end);
            t.traits.push(a.traits);
        }
        t
    }

    pub fn addresses_of(&self, person: AuthorId) -> Vec<(String, u32)> {
        let mut out: Vec<(String, u32)> = Vec::new();
        for s in self.get(person).map(|a| a.signatures).unwrap_or_default() {
            let (Some(sig), n) = (self.signature(*s), self.used.get(s.idx()).copied()) else {
                continue;
            };
            let n = n.unwrap_or(0);
            match out
                .iter_mut()
                .find(|(e, _)| e.eq_ignore_ascii_case(sig.email))
            {
                Some((_, total)) => *total += n,
                None => out.push((sig.email.to_string(), n)),
            }
        }
        out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        out
    }

    pub fn mailmap_lines(&self, person: AuthorId) -> String {
        let Some(a) = self.get(person) else {
            return String::new();
        };
        self.addresses_of(person)
            .into_iter()
            .filter(|(e, _)| !e.eq_ignore_ascii_case(a.email))
            .map(|(e, _)| format!("{} <{}> <{e}>\n", a.name, a.email))
            .collect()
    }

    pub fn is_bot(&self, id: AuthorId) -> bool {
        self.traits.get(id.idx()).is_some_and(|t| t.is_bot())
    }

    /// Replaces every Signature's and every person's email address with a number, one per address whatever its case, keeping names, people, counts and how many addresses each person has: an Index that can leave the machine (ADR-0019).
    pub fn blank_emails(&mut self) {
        let mut numbers: std::collections::HashMap<Vec<u8>, usize> =
            std::collections::HashMap::new();
        let mut blank = |emails: &Packed| {
            let mut out = Packed::default();
            for email in emails.iter() {
                let next = numbers.len();
                let n = *numbers.entry(email.to_ascii_lowercase()).or_insert(next);
                out.push(n.to_string().as_bytes());
            }
            out
        };
        self.signature_emails = blank(&self.signature_emails);
        self.author_emails = blank(&self.author_emails);
    }

    fn heap_bytes(&self) -> usize {
        self.signature_names.heap_bytes()
            + self.signature_emails.heap_bytes()
            + self.author_names.heap_bytes()
            + self.author_emails.heap_bytes()
            + self.used.heap_bytes()
            + self.person_of.heap_bytes()
            + self.members.heap_bytes()
            + self.member_ends.heap_bytes()
            + self.traits.heap_bytes()
            + bytes_of(&self.suspected_duplicates)
            + self
                .suspected_duplicates
                .iter()
                .map(bytes_of)
                .sum::<usize>()
    }

    pub fn used(&self) -> &[u32] {
        &self.used
    }

    pub fn person_of(&self, signature: SignatureId) -> Option<AuthorId> {
        self.person_of.get(signature.idx()).copied()
    }

    pub fn signature(&self, id: SignatureId) -> Option<SignatureRef<'_>> {
        Some(SignatureRef {
            name: self.signature_names.text(id.idx())?,
            email: self.signature_emails.text(id.idx())?,
        })
    }

    pub fn signature_count(&self) -> usize {
        self.person_of.len()
    }

    pub fn into_signatures(self) -> (Vec<Signature>, Vec<u32>) {
        let signatures = (0..self.person_of.len())
            .map(|i| Signature {
                name: self.signature_names.text(i).unwrap_or_default().to_string(),
                email: self
                    .signature_emails
                    .text(i)
                    .unwrap_or_default()
                    .to_string(),
            })
            .collect();
        (signatures, self.used.into_vec())
    }

    pub fn get(&self, id: AuthorId) -> Option<AuthorRef<'_>> {
        let end = *self.member_ends.get(id.idx())? as usize;
        let start = match id.idx() {
            0 => 0,
            i => *self.member_ends.get(i - 1)? as usize,
        };
        Some(AuthorRef {
            name: self.author_names.text(id.idx())?,
            email: self.author_emails.text(id.idx())?,
            signatures: self.members.get(start..end)?,
            traits: self.traits.get(id.idx()).copied().unwrap_or_default(),
        })
    }

    pub fn len(&self) -> usize {
        self.member_ends.len()
    }

    pub fn is_empty(&self) -> bool {
        self.member_ends.is_empty()
    }

    pub fn iter(&self) -> impl Iterator<Item = (AuthorId, AuthorRef<'_>)> {
        (0..self.len()).filter_map(|i| {
            let id = AuthorId(i as u32);
            self.get(id).map(|a| (id, a))
        })
    }
}

/// Texts one after another, with where each ends.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Packed {
    #[serde(with = "column_bytes")]
    pub bytes: Column<u8>,
    pub ends: Column<u32>,
}

mod column_bytes {
    use serde::{Deserializer, Serializer};

    use crate::column::Column;

    pub fn serialize<S: Serializer>(column: &Column<u8>, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_bytes(column)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Column<u8>, D::Error> {
        let bytes: serde_bytes::ByteBuf = serde::Deserialize::deserialize(d)?;
        Ok(Column::from(bytes.into_vec()))
    }
}

mod optional_ids {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    use super::NOWHERE;
    use crate::column::Column;
    use crate::FileId;

    pub fn serialize<S: Serializer>(column: &Column<u32>, s: S) -> Result<S::Ok, S::Error> {
        column
            .iter()
            .map(|&f| (f != NOWHERE).then_some(FileId(f)))
            .collect::<Vec<Option<FileId>>>()
            .serialize(s)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Column<u32>, D::Error> {
        let live: Vec<Option<FileId>> = Vec::deserialize(d)?;
        Ok(live
            .into_iter()
            .map(|f| f.map_or(NOWHERE, |f| f.0))
            .collect())
    }
}

fn bytes_of<T>(v: &Vec<T>) -> usize {
    v.capacity() * std::mem::size_of::<T>()
}

impl Packed {
    fn heap_bytes(&self) -> usize {
        self.bytes.heap_bytes() + self.ends.heap_bytes()
    }

    fn push(&mut self, s: &[u8]) -> usize {
        let bytes = self.bytes.vec_mut();
        bytes.extend_from_slice(s);
        let end = bytes.len() as u32;
        self.ends.push(end);
        self.ends.len() - 1
    }

    fn get(&self, i: usize) -> Option<&[u8]> {
        text_at(&self.bytes, &self.ends, i)
    }

    fn text(&self, i: usize) -> Option<&str> {
        std::str::from_utf8(self.get(i)?).ok()
    }

    fn iter(&self) -> impl Iterator<Item = &[u8]> {
        let bytes: &[u8] = &self.bytes;
        let ends: &[u32] = &self.ends;
        (0..ends.len()).filter_map(move |i| text_at(bytes, ends, i))
    }
}

fn text_at<'a>(bytes: &'a [u8], ends: &[u32], i: usize) -> Option<&'a [u8]> {
    let end = *ends.get(i)? as usize;
    let start = match i {
        0 => 0,
        i => *ends.get(i - 1)? as usize,
    };
    bytes.get(start..end)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathEvent {
    Added(PathId),
    Modified(PathId),
    Deleted(PathId),
    Renamed { from: PathId, to: PathId },
}

/// The place in `PathTable::live` of a path no file lives at.
pub const NOWHERE: u32 = u32::MAX;

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PathTable {
    pub names: Packed,
    #[serde(with = "optional_ids")]
    pub live: Column<u32>,
    pub current: Column<PathId>,
    pub departures: Column<[u32; 2]>,
}

impl PathTable {
    fn heap_bytes(&self) -> usize {
        self.names.heap_bytes()
            + self.live.heap_bytes()
            + self.current.heap_bytes()
            + self.departures.heap_bytes()
    }

    pub fn push_path(&mut self, path: &[u8]) -> PathId {
        let id = PathId(self.names.push(path) as u32);
        self.live.push(NOWHERE);
        id
    }

    pub fn record(&mut self, event: PathEvent) -> FileId {
        match event {
            PathEvent::Added(p) | PathEvent::Modified(p) | PathEvent::Deleted(p) => {
                let file = self.live_or_new(p);
                self.set_current(file, p);
                file
            }
            PathEvent::Renamed { from, to } => {
                let file = self.live_or_new(from);
                if let Some(slot) = self.live.get_mut(from.idx()) {
                    *slot = NOWHERE;
                }
                if let Some(slot) = self.live.get_mut(to.idx()) {
                    *slot = file.0;
                }
                self.set_current(file, to);
                self.departures.push([file.0, from.0]);
                file
            }
        }
    }

    fn live_or_new(&mut self, path: PathId) -> FileId {
        if let Some(file) = self.live_file(path) {
            return file;
        }
        let file = FileId(self.current.len() as u32);
        self.current.push(path);
        if let Some(slot) = self.live.get_mut(path.idx()) {
            *slot = file.0;
        }
        file
    }

    fn set_current(&mut self, file: FileId, path: PathId) {
        if let Some(slot) = self.current.get_mut(file.idx()) {
            *slot = path;
        }
    }

    pub fn get(&self, path: &[u8]) -> Option<FileId> {
        let at = self.names.iter().position(|n| n == path)?;
        self.live_file(PathId(at as u32))
    }

    pub fn path_name(&self, path: PathId) -> Option<&[u8]> {
        self.names.get(path.idx())
    }

    pub fn live_file(&self, path: PathId) -> Option<FileId> {
        self.live
            .get(path.idx())
            .copied()
            .filter(|&f| f != NOWHERE)
            .map(FileId)
    }

    pub fn path(&self, id: FileId) -> Option<&[u8]> {
        self.names.get(self.path_id(id)?.idx())
    }

    /// The path a file has now, or had when it was deleted: another file may have had it too.
    pub fn path_id(&self, id: FileId) -> Option<PathId> {
        self.current.get(id.idx()).copied()
    }

    pub fn path_lossy(&self, id: FileId) -> String {
        self.path(id)
            .map(|b| String::from_utf8_lossy(b).into_owned())
            .unwrap_or_default()
    }

    pub fn departures(&self) -> impl Iterator<Item = (FileId, &[u8])> {
        self.departures
            .iter()
            .filter_map(|&[file, path]| Some((FileId(file), self.names.get(path as usize)?)))
    }

    /// Every path a file is at or was renamed from, with the file.
    pub fn places(&self) -> impl Iterator<Item = (PathId, FileId)> + '_ {
        let now = self.current.iter().zip(0u32..);
        let before = self.departures.iter();
        let before = before.map(|&[file, path]| (PathId(path), FileId(file)));
        now.map(|(&path, file)| (path, FileId(file))).chain(before)
    }

    /// The paths a file was renamed from.
    pub fn earlier(&self, file: FileId) -> impl Iterator<Item = &[u8]> {
        let own = self.departures.iter().filter(move |[f, _]| *f == file.0);
        own.filter_map(|&[_, path]| self.names.get(path as usize))
    }

    pub fn len(&self) -> usize {
        self.current.len()
    }

    pub fn is_empty(&self) -> bool {
        self.current.is_empty()
    }

    pub fn path_names(&self) -> impl Iterator<Item = (PathId, &[u8])> {
        self.names
            .iter()
            .enumerate()
            .map(|(i, p)| (PathId(i as u32), p))
    }

    pub fn iter(&self) -> impl DoubleEndedIterator<Item = (FileId, &[u8])> {
        let bytes: &[u8] = &self.names.bytes;
        let ends: &[u32] = &self.names.ends;
        let files = self.current.iter().enumerate();
        files.filter_map(move |(i, p)| Some((FileId(i as u32), text_at(bytes, ends, p.idx())?)))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RepoIdentity {
    pub git_dir: String,
}

impl RepoIdentity {
    pub fn cache_key(&self) -> String {
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        let mut feed = |bytes: &[u8]| {
            for b in bytes {
                hash ^= *b as u64;
                hash = hash.wrapping_mul(0x1000_0000_01b3);
            }
        };
        feed(self.git_dir.as_bytes());
        format!("{hash:016x}")
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LinePass {
    pub lines: Vec<Option<LineDelta>>,
    pub ignored: Vec<Oid>,
    pub counted: u64,
    pub left: u64,
    pub settled: Vec<bool>,
}

impl LinePass {
    pub fn apply(self, index: &mut Index) {
        index.aside = Aside::default();
        if self.lines.len() == index.changes.len() {
            for (change, lines) in index.changes.iter_mut().zip(self.lines) {
                change.set_lines(lines);
            }
        }
        let ignored: std::collections::HashSet<Oid> = self.ignored.into_iter().collect();
        for c in index.commits.iter_mut() {
            if ignored.contains(&c.id) {
                c.flags = c.flags.with(CommitFlags::BLAME_IGNORED);
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(C)]
pub struct CoAuthor {
    pub commit: Oid,
    pub signature: SignatureId,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Index {
    pub schema_version: u32,
    pub repo: RepoIdentity,
    pub frontier: Vec<Oid>,
    pub commits: Column<CommitMeta>,
    pub changes: Column<FileChange>,
    pub subjects: Column<u8>,
    pub paths: PathTable,
    pub authors: AuthorTable,
    pub head: Column<HeadFile>,
    pub head_commit: Option<Oid>,
    pub file_history: Column<FileHistory>,
    pub history_truncated: bool,
    pub span: HistorySpan,
    #[serde(skip)]
    pub co_authors: Column<CoAuthor>,
    #[serde(skip)]
    pub aside: Aside,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct HistorySpan {
    pub commits: u64,
    pub merges: u64,
    pub oldest: Option<i64>,
    pub newest: Option<i64>,
}

impl HistorySpan {
    pub fn of(commits: &[CommitMeta]) -> HistorySpan {
        HistorySpan {
            commits: commits.len() as u64,
            merges: commits.iter().filter(|c| c.is_merge()).count() as u64,
            oldest: commits.iter().map(|c| c.time).min(),
            newest: commits.iter().map(|c| c.time).max(),
        }
    }

    pub fn joined(self, other: HistorySpan) -> HistorySpan {
        let pick = |a: Option<i64>, b: Option<i64>, f: fn(i64, i64) -> i64| match (a, b) {
            (Some(a), Some(b)) => Some(f(a, b)),
            (a, b) => a.or(b),
        };
        HistorySpan {
            commits: self.commits + other.commits,
            merges: self.merges + other.merges,
            oldest: pick(self.oldest, other.oldest, i64::min),
            newest: pick(self.newest, other.newest, i64::max),
        }
    }
}

impl Index {
    pub fn empty(repo: RepoIdentity) -> Self {
        Index {
            schema_version: SCHEMA_VERSION,
            repo,
            frontier: Vec::new(),
            commits: Column::default(),
            changes: Column::default(),
            subjects: Column::default(),
            paths: PathTable::default(),
            authors: AuthorTable::default(),
            head: Column::default(),
            head_commit: None,
            file_history: Column::default(),
            history_truncated: false,
            span: HistorySpan::default(),
            co_authors: Column::default(),
            aside: Aside::default(),
        }
    }

    /// The people a commit's `Co-authored-by:` trailers name, each once, leaving out its author and Bots.
    pub fn co_authors_of(&self, c: &CommitMeta) -> Vec<AuthorId> {
        let from = self.co_authors.partition_point(|a| a.commit < c.id);
        let author = self.author_of(c);
        let mut out: Vec<AuthorId> = Vec::new();
        for a in self.co_authors.get(from..).unwrap_or(&[]) {
            if a.commit != c.id {
                break;
            }
            let Some(person) = self.authors.person_of(a.signature) else {
                continue;
            };
            if Some(person) != author && !self.authors.is_bot(person) && !out.contains(&person) {
                out.push(person);
            }
        }
        out
    }

    pub fn subject_of(&self, c: &CommitMeta) -> &str {
        self.subjects
            .get(c.subject())
            .and_then(|b| std::str::from_utf8(b).ok())
            .unwrap_or("")
    }

    pub fn changes_of(&self, c: &CommitMeta) -> &[FileChange] {
        self.changes.get(c.changes()).unwrap_or(&[])
    }

    pub fn author_of(&self, c: &CommitMeta) -> Option<AuthorId> {
        self.authors.person_of(c.signature)
    }

    pub fn history_of(&self, file: FileId) -> Option<FileHistory> {
        self.file_history.get(file.idx()).copied()
    }

    /// About how many bytes the Index holds on the heap: every table's allocated capacity.
    pub fn heap_bytes(&self) -> usize {
        self.repo.git_dir.capacity()
            + bytes_of(&self.frontier)
            + self.commits.heap_bytes()
            + self.changes.heap_bytes()
            + self.subjects.heap_bytes()
            + self.paths.heap_bytes()
            + self.authors.heap_bytes()
            + self.head.heap_bytes()
            + self.file_history.heap_bytes()
            + self.co_authors.heap_bytes()
    }

    pub fn is_time_ordered(&self) -> bool {
        self.commits.windows(2).all(|w| match w {
            [a, b] => a.time <= b.time,
            _ => true,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commit_flags_compose_and_test() {
        let f = CommitFlags::EMPTY.with(CommitFlags::MERGE);
        assert!(f.contains(CommitFlags::MERGE));
        assert!(!CommitFlags::EMPTY.contains(CommitFlags::MERGE));
    }

    #[test]
    fn blanking_emails_keeps_names_people_counts_and_addresses_apart() {
        let mut t = AuthorTable::new(
            vec![
                Signature {
                    name: "Ada".into(),
                    email: "ada@example.com".into(),
                },
                Signature {
                    name: "Ada L".into(),
                    email: "ADA@example.com".into(),
                },
                Signature {
                    name: "Ada".into(),
                    email: "ada@home.example".into(),
                },
            ],
            vec![3, 2, 1],
            vec![AuthorId(0), AuthorId(0), AuthorId(0)],
            vec![Author {
                name: "Ada".into(),
                email: "ada@example.com".into(),
                signatures: vec![SignatureId(0), SignatureId(1), SignatureId(2)],
                traits: PersonTraits::SAME_NAME,
            }],
            Vec::new(),
        );
        let before = t.addresses_of(AuthorId(0)).len();
        t.blank_emails();
        assert_eq!(t.signature_count(), 3);
        assert_eq!(
            t.signature(SignatureId(1)),
            Some(SignatureRef {
                name: "Ada L",
                email: "0"
            })
        );
        assert_eq!(t.signature(SignatureId(2)).map(|s| s.email), Some("1"));
        let ada = t
            .get(AuthorId(0))
            .map(|a| (a.name, a.email, a.signatures.len()));
        assert_eq!(ada, Some(("Ada", "0", 3)));
        assert_eq!(t.used(), &[3, 2, 1]);
        assert_eq!(before, 2);
        assert_eq!(
            t.addresses_of(AuthorId(0)),
            vec![("0".to_string(), 5), ("1".to_string(), 1)]
        );
        let bytes =
            bincode::serde::encode_to_vec(&t, bincode::config::standard()).unwrap_or_default();
        assert!(!bytes.contains(&b'@'));
        assert!(!bytes.windows(7).any(|w| w == b"example"));
    }

    #[test]
    fn a_rename_moves_the_file_and_frees_the_old_path() {
        let mut t = PathTable::default();
        let old = t.push_path(b"old/path.txt");
        let new = t.push_path(b"new/path.txt");

        let created = t.record(PathEvent::Added(old));
        let moved = t.record(PathEvent::Renamed { from: old, to: new });
        assert_eq!(created, moved, "a rename keeps the file's identity");
        assert_eq!(t.path(moved), Some(b"new/path.txt".as_slice()));
        assert_eq!(t.get(b"new/path.txt"), Some(moved));
        assert_eq!(t.get(b"old/path.txt"), None, "nothing lives there now");
        assert_eq!(
            t.departures().collect::<Vec<_>>(),
            vec![(moved, b"old/path.txt".as_slice())]
        );
        assert_eq!(t.len(), 1);
    }

    #[test]
    fn a_new_file_at_a_vacated_path_is_a_different_file() {
        let mut t = PathTable::default();
        let a = t.push_path(b"lib.rs");
        let b = t.push_path(b"lib_old.rs");
        let original = t.record(PathEvent::Added(a));
        t.record(PathEvent::Renamed { from: a, to: b });
        let fresh = t.record(PathEvent::Added(a));
        assert_ne!(original, fresh);
        assert_eq!(t.get(b"lib_old.rs"), Some(original));
        assert_eq!(t.get(b"lib.rs"), Some(fresh));
    }

    #[test]
    fn a_file_deleted_and_re_added_at_the_same_path_is_the_same_file() {
        let mut t = PathTable::default();
        let p = t.push_path(b"a.txt");
        let first = t.record(PathEvent::Added(p));
        t.record(PathEvent::Deleted(p));
        assert_eq!(t.record(PathEvent::Added(p)), first);
    }

    #[test]
    fn walking_every_file_tells_each_path_where_it_is_now_from_either_end() {
        let mut t = PathTable::default();
        assert_eq!(t.iter().next(), None);
        let paths: [&[u8]; 4] = [b"a", b"", b"sub/b", b"c"];
        let [a, empty, b, c] = paths.map(|p| t.push_path(p));
        let first = t.record(PathEvent::Added(a));
        let second = t.record(PathEvent::Added(empty));
        t.record(PathEvent::Renamed { from: a, to: b });
        let third = t.record(PathEvent::Added(c));
        let told: Vec<(FileId, &[u8])> = t.iter().collect();
        let [_, nothing, moved, last] = paths;
        assert_eq!(told, vec![(first, moved), (second, nothing), (third, last)]);
        let by_hand: Vec<(FileId, &[u8])> = (0..t.len() as u32)
            .filter_map(|f| Some((FileId(f), t.path(FileId(f))?)))
            .collect();
        assert_eq!(told, by_hand);
        let mut back: Vec<(FileId, &[u8])> = t.iter().rev().collect();
        back.reverse();
        assert_eq!(back, told);
        assert_eq!(
            t.path_names().map(|(_, p)| p).collect::<Vec<_>>(),
            paths.to_vec()
        );
    }

    #[test]
    fn non_utf8_paths_survive() {
        let mut t = PathTable::default();
        let weird: &[u8] = &[b'a', 0xff, 0xfe, b'.', b'r', b's'];
        let p = t.push_path(weird);
        let id = t.record(PathEvent::Added(p));
        assert_eq!(t.path(id), Some(weird));
        assert!(t.path_lossy(id).contains('\u{fffd}'));
    }

    #[test]
    fn cache_key_is_stable_and_distinguishes_repos() {
        let a = RepoIdentity {
            git_dir: "/home/x/proj/.git".into(),
        };
        let mut b = a.clone();
        b.git_dir = "/home/x/other/.git".into();
        assert_eq!(a.cache_key(), a.cache_key());
        assert_ne!(a.cache_key(), b.cache_key());
        assert_eq!(a.cache_key().len(), 16);
    }

    #[test]
    fn time_ordering_invariant_detects_violation() {
        let mut idx = Index::empty(RepoIdentity {
            git_dir: "/tmp/x".into(),
        });
        let mk = |time| CommitMeta {
            id: Oid::ZERO,
            time,
            signature: SignatureId(0),
            flags: CommitFlags::EMPTY,
            changes_start: 0,
            changes_len: 0,
            offset_minutes: 0,
            author_delta: 0,
            kind: CommitKind::Other,
            subject_start: 0,
            subject_len: 0,
        };
        idx.commits = vec![mk(10), mk(20), mk(30)].into();
        assert!(idx.is_time_ordered());
        idx.commits = vec![mk(10), mk(30), mk(20)].into();
        assert!(!idx.is_time_ordered());
    }
}
