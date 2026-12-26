use std::io;
use std::mem::offset_of;

use commitscape_core::{
    AuthorId, AuthorTable, CoAuthor, Column, CommitMeta, FileChange, FileHistory, HeadFile,
    HistorySpan, Index, Oid, Packed, ParentTable, PathTable, Record, RepoIdentity,
};
use commitscape_metrics::Options;
use serde::{Deserialize, Serialize};

use super::planes::Shape;
use super::{Pack, PackError};

/// The sections of a pack of format 6, in the order they are written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(usize)]
pub(super) enum Section {
    Rest,
    Commits,
    Changes,
    Subjects,
    Arrival,
    Mainline,
    ParentEnds,
    Parents,
    CoAuthors,
    Frontier,
    PathNames,
    PathEnds,
    PathLive,
    PathCurrent,
    PathDepartures,
    SignatureNames,
    SignatureNameEnds,
    SignatureEmails,
    SignatureEmailEnds,
    SignatureUsed,
    SignaturePerson,
    AuthorNames,
    AuthorNameEnds,
    AuthorEmails,
    AuthorEmailEnds,
    AuthorMembers,
    AuthorMemberEnds,
    AuthorTraits,
    Head,
    FileHistory,
}

pub(super) const SECTIONS: usize = 30;

/// The columns every other one stands on, kept once beside the cache too.
pub(super) const LONG: [usize; 3] = [
    Section::Commits as usize,
    Section::Changes as usize,
    Section::Subjects as usize,
];

/// The columns that hold email addresses.
pub(super) const EMAILS: [usize; 4] = [
    Section::SignatureEmails as usize,
    Section::SignatureEmailEnds as usize,
    Section::AuthorEmails as usize,
    Section::AuthorEmailEnds as usize,
];

const TEXT: Shape = Shape::of(1);

const NUMBER: Shape = Shape::of(4);

const STEPS: Shape = Shape::steps(4, &[(0, 4)]);

const COMMITS: Shape = Shape::steps(
    CommitMeta::SIZE,
    &[
        (offset_of!(CommitMeta, time), 8),
        (offset_of!(CommitMeta, changes_start), 4),
        (offset_of!(CommitMeta, subject_start), 4),
    ],
)
.plain(
    offset_of!(CommitMeta, id),
    offset_of!(CommitMeta, id) + Oid::SIZE,
);

const CHANGES: Shape = Shape::steps(FileChange::SIZE, &[(offset_of!(FileChange, file), 4)]);

const HEAD: Shape = Shape::steps(
    HeadFile::SIZE,
    &[
        (offset_of!(HeadFile, file), 4),
        (offset_of!(HeadFile, path), 4),
    ],
)
.plain(
    offset_of!(HeadFile, blob),
    offset_of!(HeadFile, blob) + Oid::SIZE,
);

const CO_AUTHORS: Shape = Shape::of(CoAuthor::SIZE).plain(
    offset_of!(CoAuthor, commit),
    offset_of!(CoAuthor, commit) + Oid::SIZE,
);

/// How each section's records are laid out, in the order of `Section`.
pub(super) const SHAPES: [Shape; SECTIONS] = [
    TEXT,
    COMMITS,
    CHANGES,
    TEXT,
    Shape::steps(8, &[(0, 8)]),
    TEXT,
    STEPS,
    STEPS,
    CO_AUTHORS,
    Shape::of(Oid::SIZE).plain(0, Oid::SIZE),
    TEXT,
    STEPS,
    STEPS,
    STEPS,
    Shape::steps(8, &[(0, 4), (4, 4)]),
    TEXT,
    STEPS,
    TEXT,
    STEPS,
    NUMBER,
    STEPS,
    TEXT,
    STEPS,
    TEXT,
    STEPS,
    STEPS,
    STEPS,
    TEXT,
    HEAD,
    Shape::of(FileHistory::SIZE),
];

/// One section's records, whatever they are.
pub(super) trait Rows: Sync {
    fn count(&self) -> usize;

    /// Puts the records from `from` up to `to` at the end of `out`, as they lie in memory.
    fn fill(&self, from: usize, to: usize, out: &mut Vec<u8>);

    fn lay(&self, laying: &commitscape_map::Laying, section: usize) -> io::Result<()>;
}

struct Records<'a, T>(&'a [T]);

impl<T: Record> Rows for Records<'_, T> {
    fn count(&self) -> usize {
        self.0.len()
    }

    fn fill(&self, from: usize, to: usize, out: &mut Vec<u8>) {
        let items = self.0.get(from..to).unwrap_or(&[]);
        let start = out.len();
        out.resize(start + items.len() * T::SIZE, 0);
        let slots = out.get_mut(start..).unwrap_or_default();
        for (item, slot) in items.iter().zip(slots.chunks_exact_mut(T::SIZE)) {
            item.write_to(slot);
        }
    }

    fn lay(&self, laying: &commitscape_map::Laying, section: usize) -> io::Result<()> {
        laying.write(section, self.0)
    }
}

pub(super) struct Text<'a>(pub(super) &'a [u8]);

impl Rows for Text<'_> {
    fn count(&self) -> usize {
        self.0.len()
    }

    fn fill(&self, from: usize, to: usize, out: &mut Vec<u8>) {
        out.extend_from_slice(self.0.get(from..to).unwrap_or(&[]));
    }

    fn lay(&self, laying: &commitscape_map::Laying, section: usize) -> io::Result<()> {
        laying.write_at(section, 0, self.0)
    }
}

/// What a pack holds beside its columns.
#[derive(Serialize)]
struct RestOf<'a> {
    format: u32,
    name: &'a str,
    head: &'a Option<String>,
    lineage: u64,
    anchor: i64,
    options: Options,
    lines_counted: bool,
    lines_complete: bool,
    lines_mainline: bool,
    logins: &'a [(u32, String)],
    colours: &'a [(u32, u8)],
    releases: &'a [(String, i64)],
    release_commits: &'a [(String, String)],
    schema_version: u32,
    repo: &'a RepoIdentity,
    head_commit: Option<Oid>,
    history_truncated: bool,
    span: HistorySpan,
    suspected_duplicates: &'a [Vec<AuthorId>],
}

#[derive(Serialize, Deserialize)]
struct Rest {
    format: u32,
    name: String,
    head: Option<String>,
    lineage: u64,
    anchor: i64,
    options: Options,
    lines_counted: bool,
    lines_complete: bool,
    lines_mainline: bool,
    logins: Vec<(u32, String)>,
    colours: Vec<(u32, u8)>,
    releases: Vec<(String, i64)>,
    release_commits: Vec<(String, String)>,
    schema_version: u32,
    repo: RepoIdentity,
    head_commit: Option<Oid>,
    history_truncated: bool,
    span: HistorySpan,
    suspected_duplicates: Vec<Vec<AuthorId>>,
}

/// What a pack holds beside its columns, as the bytes of its first section.
pub(super) fn rest_of(pack: &Pack, format: u32) -> Result<Vec<u8>, PackError> {
    let index = &pack.index;
    let rest = RestOf {
        format,
        name: &pack.name,
        head: &pack.head,
        lineage: pack.lineage,
        anchor: pack.anchor,
        options: pack.options,
        lines_counted: pack.lines_counted,
        lines_complete: pack.lines_complete,
        lines_mainline: pack.lines_mainline,
        logins: &pack.logins,
        colours: &pack.colours,
        releases: &pack.releases,
        release_commits: &pack.release_commits,
        schema_version: index.schema_version,
        repo: &index.repo,
        head_commit: index.head_commit,
        history_truncated: index.history_truncated,
        span: index.span,
        suspected_duplicates: &index.authors.suspected_duplicates,
    };
    bincode::serde::encode_to_vec(&rest, super::config())
        .map_err(|e| PackError::Encode(e.to_string()))
}

/// A pack's first section with another anchor in it.
pub(super) fn anchored(rest: &[u8], anchor: i64) -> Result<Vec<u8>, PackError> {
    let rest = Rest {
        anchor,
        ..super::decoded(rest)?
    };
    bincode::serde::encode_to_vec(&rest, super::config())
        .map_err(|e| PackError::Encode(e.to_string()))
}

/// Every section of a pack, in order, over the pack itself.
pub(super) fn rows_of<'a>(pack: &'a Pack, rest: &'a [u8]) -> [Box<dyn Rows + 'a>; SECTIONS] {
    fn records<'r, T: Record>(items: &'r [T]) -> Box<dyn Rows + 'r> {
        Box::new(Records(items))
    }
    fn text<'r>(bytes: &'r [u8]) -> Box<dyn Rows + 'r> {
        Box::new(Text(bytes))
    }
    let index = &pack.index;
    let (paths, authors) = (&index.paths, &index.authors);
    [
        text(rest),
        records(&index.commits),
        records(&index.changes),
        text(&index.subjects),
        records(pack.arrival.times()),
        text(&pack.mainline),
        records(&pack.parents.ends),
        records(&pack.parents.parents),
        records(&index.co_authors),
        records(&index.frontier),
        text(&paths.names.bytes),
        records(&paths.names.ends),
        records(&paths.live),
        records(&paths.current),
        records(&paths.departures),
        text(&authors.signature_names.bytes),
        records(&authors.signature_names.ends),
        text(&authors.signature_emails.bytes),
        records(&authors.signature_emails.ends),
        records(&authors.used),
        records(&authors.person_of),
        text(&authors.author_names.bytes),
        records(&authors.author_names.ends),
        text(&authors.author_emails.bytes),
        records(&authors.author_emails.ends),
        records(&authors.members),
        records(&authors.member_ends),
        records(&authors.traits),
        records(&index.head),
        records(&index.file_history),
    ]
}

/// Where a pack's columns are read from: a file they are read in place from, or bytes in memory.
pub(super) trait Columns {
    fn column<T: Record>(&self, section: Section) -> Result<Column<T>, PackError>;
}

impl Columns for commitscape_map::Laid {
    fn column<T: Record>(&self, section: Section) -> Result<Column<T>, PackError> {
        commitscape_map::Laid::column(self, section as usize)
            .map_err(|e| PackError::Decode(e.to_string()))
    }
}

impl Columns for Vec<Vec<u8>> {
    fn column<T: Record>(&self, section: Section) -> Result<Column<T>, PackError> {
        let bytes = self.get(section as usize).map_or(&[][..], Vec::as_slice);
        if bytes.is_empty() {
            return Ok(Column::default());
        }
        super::column(commitscape_map::Records::<T>::copied(bytes))
    }
}

/// Whether every record of a stretch of a section is one, for the sections whose records can be something else.
pub(super) fn valid(section: usize, bytes: &[u8]) -> bool {
    fn all<T: Record>(bytes: &[u8]) -> bool {
        bytes.chunks_exact(T::SIZE).all(T::valid)
    }
    if section == Section::Commits as usize {
        all::<CommitMeta>(bytes)
    } else if section == Section::Changes as usize {
        all::<FileChange>(bytes)
    } else if section == Section::Head as usize {
        all::<HeadFile>(bytes)
    } else {
        true
    }
}

/// A column that loops over every commit look a record up in each time, copied onto the heap unless its mapping is there for good, because that costs less than going through one that is not.
fn near<T: Record>(from: &impl Columns, section: Section) -> Result<Column<T>, PackError> {
    let column = from.column::<T>(section)?;
    Ok(if column.is_held() {
        column.into_vec().into()
    } else {
        column
    })
}

/// A pack from its first section and its columns. The long ones, and the text, stay where they are read from.
pub(super) fn pack_of(rest: &[u8], from: &impl Columns) -> Result<Pack, PackError> {
    let format: u32 = super::decoded(rest)?;
    if !super::FORMATS_READ.contains(&format) {
        return Err(PackError::Format(format));
    }
    let rest: Rest = super::decoded(rest)?;
    let packed = |bytes: Section, ends: Section| -> Result<Packed, PackError> {
        Ok(Packed {
            bytes: from.column(bytes)?,
            ends: near(from, ends)?,
        })
    };
    let index = Index {
        schema_version: rest.schema_version,
        repo: rest.repo,
        frontier: from.column::<Oid>(Section::Frontier)?.into_vec(),
        commits: from.column(Section::Commits)?,
        changes: from.column(Section::Changes)?,
        subjects: from.column(Section::Subjects)?,
        paths: PathTable {
            names: packed(Section::PathNames, Section::PathEnds)?,
            live: from.column(Section::PathLive)?,
            current: near(from, Section::PathCurrent)?,
            departures: from.column(Section::PathDepartures)?,
        },
        authors: AuthorTable {
            signature_names: packed(Section::SignatureNames, Section::SignatureNameEnds)?,
            signature_emails: packed(Section::SignatureEmails, Section::SignatureEmailEnds)?,
            used: near(from, Section::SignatureUsed)?,
            person_of: near(from, Section::SignaturePerson)?,
            author_names: packed(Section::AuthorNames, Section::AuthorNameEnds)?,
            author_emails: packed(Section::AuthorEmails, Section::AuthorEmailEnds)?,
            members: near(from, Section::AuthorMembers)?,
            member_ends: near(from, Section::AuthorMemberEnds)?,
            traits: near(from, Section::AuthorTraits)?,
            suspected_duplicates: rest.suspected_duplicates,
        },
        head: near(from, Section::Head)?,
        head_commit: rest.head_commit,
        file_history: near(from, Section::FileHistory)?,
        history_truncated: rest.history_truncated,
        span: rest.span,
        co_authors: from.column(Section::CoAuthors)?,
        aside: Default::default(),
    };
    Ok(Pack {
        format: rest.format,
        name: rest.name,
        head: rest.head,
        lineage: rest.lineage,
        anchor: rest.anchor,
        options: rest.options,
        lines_counted: rest.lines_counted,
        lines_complete: rest.lines_complete,
        lines_mainline: rest.lines_mainline,
        index,
        logins: rest.logins,
        colours: rest.colours,
        releases: rest.releases,
        release_commits: rest.release_commits,
        mainline: from.column(Section::Mainline)?,
        arrival: from.column::<i64>(Section::Arrival)?.into(),
        parents: ParentTable {
            ends: near(from, Section::ParentEnds)?,
            parents: near(from, Section::Parents)?,
        },
    })
}
