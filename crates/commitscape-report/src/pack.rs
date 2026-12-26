mod beside;
mod chunks;
mod planes;
mod tables;

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

use commitscape_core::{
    CoAuthor, Column, CommitMeta, FileChange, Index, Oid, ParentTable, Record, SignatureId,
};
use commitscape_map::{Laid, Laying, Records};
use commitscape_metrics::Options;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};

use crate::arrivals::Arrivals;
use crate::report::{Known, Report};

pub use beside::{keep, kept};
pub use chunks::{write_again, Previous};

pub const MAGIC: &[u8] = b"commitscape pack 6\n";

const MAGIC_5: &[u8] = b"commitscape pack 5\n";

const MAGIC_4: &[u8] = b"commitscape pack 4\n";

const MAGIC_3: &[u8] = b"commitscape pack 3\n";

const MAGIC_2: &[u8] = b"commitscape pack 1\n";

const UNPACKED: [u8; 8] = *b"CSUNPK06";

pub const FORMAT: u32 = 6;

/// The pack formats this release reads: the one it writes, and the ones before, which an engine service of an earlier release reads.
pub const FORMATS_READ: [u32; 5] = [2, 3, 4, 5, FORMAT];

const LEVEL: u32 = 6;

const SECTIONS_5: usize = 8;

const SECTIONS_4: usize = 7;

const SECTIONS_3: usize = 5;

const NO_ARRIVAL: i64 = i64::MIN;

const CO_AUTHOR: usize = 24;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Pack {
    pub format: u32,
    pub name: String,
    pub head: Option<String>,
    pub lineage: u64,
    pub anchor: i64,
    pub options: Options,
    pub lines_counted: bool,
    pub lines_complete: bool,
    pub lines_mainline: bool,
    pub index: Index,
    pub logins: Vec<(u32, String)>,
    pub colours: Vec<(u32, u8)>,
    pub releases: Vec<(String, i64)>,
    pub release_commits: Vec<(String, String)>,
    pub mainline: Column<u8>,
    pub arrival: Arrivals,
    #[serde(skip)]
    pub parents: ParentTable,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Reading {
    pub lineage: u64,
    pub lines_complete: bool,
    pub lines_mainline: bool,
    pub mainline: Vec<u8>,
    pub arrival: Vec<Option<i64>>,
    pub release_commits: Vec<(String, String)>,
    pub parents: ParentTable,
}

#[derive(Debug)]
pub enum PackError {
    Io(std::io::Error),
    NotAPack,
    Format(u32),
    Encode(String),
    Decode(String),
}

impl std::fmt::Display for PackError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PackError::Io(e) => write!(f, "could not read or write the pack: {e}"),
            PackError::NotAPack => write!(f, "not a commitscape pack"),
            PackError::Format(n) => write!(f, "pack format {n}, expected {FORMAT}"),
            PackError::Encode(e) => write!(f, "could not encode the pack: {e}"),
            PackError::Decode(e) => write!(f, "could not decode the pack: {e}"),
        }
    }
}

impl std::error::Error for PackError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            PackError::Io(e) => Some(e),
            _ => None,
        }
    }
}

impl From<std::io::Error> for PackError {
    fn from(e: std::io::Error) -> Self {
        PackError::Io(e)
    }
}

impl Pack {
    /// Makes the pack of a Report's Index at its head, with what the same reading worked out beside it, and every email address in it blanked once the people and their logins are resolved.
    pub fn of(report: Report, reading: Reading) -> Pack {
        let mut pack = Pack::with_addresses(Report {
            release_commits: reading.release_commits,
            mainline: reading.mainline.into(),
            arrival: reading.arrival.into(),
            parents: reading.parents,
            ..report
        });
        pack.lineage = reading.lineage;
        pack.lines_complete = reading.lines_complete;
        pack.lines_mainline = reading.lines_mainline;
        pack.index.authors.blank_emails();
        pack
    }

    /// Makes a pack of a Report as `of` does, with its people and logins resolved but every email address still in it: one that must not leave the machine.
    pub fn with_addresses(report: Report) -> Pack {
        let Known { logins, colours } = match report.known {
            Some(known) => known,
            None => Known::of(&report.index, &report.accounts),
        };
        Pack {
            format: FORMAT,
            name: report.name,
            head: report.index.head_commit.map(|h| h.to_hex()),
            lineage: 0,
            anchor: report.anchor,
            options: report.options,
            lines_counted: report.lines_counted,
            lines_complete: false,
            lines_mainline: false,
            index: report.index,
            logins,
            colours,
            releases: report.releases,
            release_commits: report.release_commits,
            mainline: report.mainline,
            arrival: report.arrival,
            parents: report.parents,
        }
    }

    /// About how many bytes the pack holds in memory once read.
    pub fn heap_bytes(&self) -> usize {
        let text = |s: &String| s.capacity();
        self.index.heap_bytes()
            + std::mem::size_of::<Pack>()
            + text(&self.name)
            + self.head.as_ref().map_or(0, text)
            + self.logins.capacity() * std::mem::size_of::<(u32, String)>()
            + self.logins.iter().map(|(_, l)| text(l)).sum::<usize>()
            + self.colours.capacity() * std::mem::size_of::<(u32, u8)>()
            + self.releases.capacity() * std::mem::size_of::<(String, i64)>()
            + self.releases.iter().map(|(n, _)| text(n)).sum::<usize>()
            + self.release_commits.capacity() * std::mem::size_of::<(String, String)>()
            + self
                .release_commits
                .iter()
                .map(|(n, c)| text(n) + text(c))
                .sum::<usize>()
            + self.mainline.heap_bytes()
            + self.arrival.heap_bytes()
            + self.parents.ends.heap_bytes()
            + self.parents.parents.heap_bytes()
    }
}

fn config() -> bincode::config::Configuration {
    bincode::config::standard()
}

struct Counting<W: Write> {
    inner: W,
    n: u64,
}

impl<W: Write> Write for Counting<W> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let n = self.inner.write(buf)?;
        self.n += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }
}

fn section<W: Write>(
    out: &mut Counting<W>,
    fill: &mut dyn FnMut(&mut dyn Write) -> std::io::Result<()>,
) -> std::io::Result<(u64, u64)> {
    let start = out.n;
    let n = {
        let mut raw = Counting {
            inner: BufWriter::with_capacity(
                1 << 16,
                ZlibEncoder::new(&mut *out, Compression::new(LEVEL)),
            ),
            n: 0,
        };
        fill(&mut raw)?;
        let n = raw.n;
        raw.inner
            .into_inner()
            .map_err(std::io::IntoInnerError::into_error)?
            .finish()?;
        n
    };
    Ok((n, out.n - start))
}

fn records<T: Record>(out: &mut dyn Write, items: &[T]) -> std::io::Result<()> {
    let mut buf = vec![0u8; T::SIZE * 4096];
    for chunk in items.chunks(4096) {
        for (r, slot) in chunk.iter().zip(buf.chunks_exact_mut(T::SIZE)) {
            r.write_to(slot);
        }
        out.write_all(buf.get(..chunk.len() * T::SIZE).unwrap_or(&[]))?;
    }
    Ok(())
}

/// Writes a pack: its magic line, its columns and what it holds beside them cut into chunks and packed on every thread, and a table of the chunks at the end.
pub fn write_pack(pack: &Pack, out: &mut (impl Write + Send)) -> Result<(), PackError> {
    chunks::write(pack, None, out)
}

/// Writes a pack as `write_pack` does, taking every chunk that is the same as in an earlier pack from it rather than packing it again.
pub fn write_pack_after(
    pack: &Pack,
    before: &Previous,
    out: &mut (impl Write + Send),
) -> Result<(), PackError> {
    chunks::write(pack, Some(before), out)
}

/// Writes a pack in format 5, for an engine service that reads no newer one: its magic line, the zlib of its bincode without the Index's long columns, then each column as zlib of its records (the commits' parents and co-authors last), and a table of the sections' sizes at the end.
pub fn write_pack_5(pack: &mut Pack, out: &mut impl Write) -> Result<(), PackError> {
    write_columns(pack, 5, out)
}

/// Writes a pack in format 4, for an engine service that reads no newer one: as `write_pack_5` does, without the commits' co-authors.
pub fn write_pack_4(pack: &mut Pack, out: &mut impl Write) -> Result<(), PackError> {
    write_columns(pack, 4, out)
}

/// Writes a pack in format 3, for an engine service that reads no newer one: as `write_pack_4` does, without the commits' parents.
pub fn write_pack_3(pack: &mut Pack, out: &mut impl Write) -> Result<(), PackError> {
    write_columns(pack, 3, out)
}

fn write_columns(pack: &mut Pack, format: u32, out: &mut impl Write) -> Result<(), PackError> {
    let was = std::mem::replace(&mut pack.format, format);
    let commits = std::mem::take(&mut pack.index.commits);
    let changes = std::mem::take(&mut pack.index.changes);
    let subjects = std::mem::take(&mut pack.index.subjects);
    let arrival = std::mem::take(&mut pack.arrival);
    let parents = std::mem::take(&mut pack.parents);
    let co_authors = std::mem::take(&mut pack.index.co_authors);
    let written = write_sections(
        pack,
        Columns {
            commits: &commits,
            changes: &changes,
            subjects: &subjects,
            arrival: arrival.times(),
            parents: (format >= 4).then_some(&parents),
            co_authors: (format >= 5).then_some(&*co_authors),
        },
        out,
    );
    pack.index.commits = commits;
    pack.index.changes = changes;
    pack.index.subjects = subjects;
    pack.arrival = arrival;
    pack.parents = parents;
    pack.index.co_authors = co_authors;
    pack.format = was;
    written
}

/// Writes a pack in format 2, for an engine service that reads no other: its magic line, then the zlib of the whole pack's bincode, columns included.
pub fn write_pack_2(pack: &mut Pack, out: &mut impl Write) -> Result<(), PackError> {
    let format = std::mem::replace(&mut pack.format, 2);
    out.write_all(MAGIC_2)?;
    let mut z = ZlibEncoder::new(&mut *out, Compression::new(LEVEL));
    let written = bincode::serde::encode_into_std_write(&*pack, &mut z, config())
        .map(|_| ())
        .map_err(|e| PackError::Decode(e.to_string()));
    pack.format = format;
    written?;
    z.finish()?;
    Ok(())
}

struct Columns<'c> {
    commits: &'c [CommitMeta],
    changes: &'c [FileChange],
    subjects: &'c [u8],
    arrival: &'c [i64],
    parents: Option<&'c ParentTable>,
    co_authors: Option<&'c [CoAuthor]>,
}

fn write_sections(rest: &Pack, c: Columns<'_>, out: &mut impl Write) -> Result<(), PackError> {
    out.write_all(match (&c.parents, &c.co_authors) {
        (Some(_), Some(_)) => MAGIC_5,
        (Some(_), None) => MAGIC_4,
        _ => MAGIC_3,
    })?;
    let mut out = Counting { inner: out, n: 0 };
    let mut sizes = Vec::with_capacity(SECTIONS_5);
    sizes.push(section(&mut out, &mut |mut w| {
        bincode::serde::encode_into_std_write(rest, &mut w, config())
            .map(|_| ())
            .map_err(|e| std::io::Error::other(e.to_string()))
    })?);
    sizes.push(section(&mut out, &mut |w| records(w, c.commits))?);
    sizes.push(section(&mut out, &mut |w| records(w, c.changes))?);
    sizes.push(section(&mut out, &mut |w| w.write_all(c.subjects))?);
    sizes.push(section(&mut out, &mut |w| records(w, c.arrival))?);
    if let Some(parents) = c.parents {
        sizes.push(section(&mut out, &mut |w| records(w, &parents.ends))?);
        sizes.push(section(&mut out, &mut |w| records(w, &parents.parents))?);
    }
    if let Some(co_authors) = c.co_authors {
        sizes.push(section(&mut out, &mut |w| {
            for a in co_authors {
                w.write_all(&a.commit.0)?;
                w.write_all(&a.signature.0.to_le_bytes())?;
            }
            Ok(())
        })?);
    }
    for (raw, packed) in &sizes {
        out.write_all(&raw.to_le_bytes())?;
        out.write_all(&packed.to_le_bytes())?;
    }
    out.write_all(&(sizes.len() as u32).to_le_bytes())?;
    Ok(())
}

const fn tail_of(count: usize) -> usize {
    4 + 16 * count
}

fn sections(
    tail: &[u8],
    size: u64,
    count: usize,
    magic: usize,
) -> Result<Vec<(u64, u64, u64)>, PackError> {
    let bad = || PackError::Decode("the section table does not add up".into());
    let at_end = tail_of(count);
    let said = tail
        .get(at_end - 4..at_end)
        .and_then(|b| b.try_into().ok())
        .map(u32::from_le_bytes)
        .ok_or_else(bad)?;
    if said as usize != count {
        return Err(bad());
    }
    let mut at = magic as u64;
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let e = 16 * i;
        let raw = tail
            .get(e..e + 8)
            .and_then(|b| b.try_into().ok())
            .map(u64::from_le_bytes)
            .ok_or_else(bad)?;
        let packed = tail
            .get(e + 8..e + 16)
            .and_then(|b| b.try_into().ok())
            .map(u64::from_le_bytes)
            .ok_or_else(bad)?;
        out.push((at, packed, raw));
        at = at.checked_add(packed).ok_or_else(bad)?;
    }
    if at + at_end as u64 != size {
        return Err(bad());
    }
    Ok(out)
}

fn layout_of(head: &[u8]) -> Option<(u32, usize, usize)> {
    if head.starts_with(MAGIC_5) {
        Some((5, SECTIONS_5, MAGIC_5.len()))
    } else if head.starts_with(MAGIC_4) {
        Some((4, SECTIONS_4, MAGIC_4.len()))
    } else if head.starts_with(MAGIC_3) {
        Some((3, SECTIONS_3, MAGIC_3.len()))
    } else {
        None
    }
}

fn table(bytes: &[u8], count: usize, magic: usize) -> Result<Vec<(u64, u64, u64)>, PackError> {
    let from = bytes
        .len()
        .checked_sub(tail_of(count))
        .ok_or(PackError::NotAPack)?;
    sections(
        bytes.get(from..).unwrap_or(&[]),
        bytes.len() as u64,
        count,
        magic,
    )
}

type Table = Vec<(u64, u64, u64)>;

fn footer(file: &File) -> Result<(u32, Table), PackError> {
    let size = file.metadata()?.len();
    let mut head = vec![0u8; MAGIC.len()];
    commitscape_map::read_exact_at(file, &mut head, 0)?;
    let (format, count, magic) = layout_of(&head).ok_or(PackError::NotAPack)?;
    let mut tail = vec![0u8; tail_of(count)];
    commitscape_map::read_exact_at(
        file,
        &mut tail,
        size.checked_sub(tail_of(count) as u64)
            .ok_or(PackError::NotAPack)?,
    )?;
    Ok((format, sections(&tail, size, count, magic)?))
}

fn inflate(bytes: &[u8], raw: u64) -> Result<Vec<u8>, PackError> {
    let mut out = Vec::with_capacity(usize::try_from(raw).unwrap_or(0));
    ZlibDecoder::new(bytes).read_to_end(&mut out)?;
    if out.len() as u64 != raw {
        return Err(PackError::Decode(
            "a section is not as long as its table says".into(),
        ));
    }
    Ok(out)
}

fn decoded<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, PackError> {
    bincode::serde::decode_from_slice(bytes, config())
        .map(|(value, _)| value)
        .map_err(|e| PackError::Decode(e.to_string()))
}

fn decoded_rest(bytes: &[u8], want: u32) -> Result<Pack, PackError> {
    let format: u32 = decoded(bytes)?;
    if format != want {
        return Err(PackError::Format(format));
    }
    decoded(bytes)
}

fn column<T: Record>(records: std::io::Result<Records<T>>) -> Result<Column<T>, PackError> {
    Ok(Column::mapped(Box::new(
        records.map_err(|e| PackError::Decode(e.to_string()))?,
    )))
}

fn co_authors(bytes: &[u8]) -> Vec<CoAuthor> {
    bytes
        .as_chunks::<CO_AUTHOR>()
        .0
        .iter()
        .filter_map(|b| {
            let (commit, signature) = b.split_first_chunk::<20>()?;
            Some(CoAuthor {
                commit: Oid(*commit),
                signature: SignatureId(u32::from_le_bytes(signature.try_into().ok()?)),
            })
        })
        .collect()
}

fn numbers(bytes: &[u8]) -> Vec<u32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&b| u32::from_le_bytes(b))
        .collect()
}

/// Reads a pack `write_pack` wrote, or one of an earlier format, whole into memory.
pub fn read_pack(bytes: &[u8]) -> Result<Pack, PackError> {
    if bytes.starts_with(MAGIC) {
        return chunks::read(bytes);
    }
    if let Some(rest) = bytes.strip_prefix(MAGIC_2) {
        return read_pack_2(rest);
    }
    let (format, count, magic) = layout_of(bytes).ok_or(PackError::NotAPack)?;
    let sections = table(bytes, count, magic)?;
    let part = |i: usize| -> Result<Vec<u8>, PackError> {
        let &(at, packed, raw) = sections
            .get(i)
            .ok_or_else(|| PackError::Decode("a section is missing".into()))?;
        let at = usize::try_from(at).map_err(|e| PackError::Decode(e.to_string()))?;
        let to = at + usize::try_from(packed).map_err(|e| PackError::Decode(e.to_string()))?;
        inflate(bytes.get(at..to).unwrap_or(&[]), raw)
    };
    let mut pack = with_short_columns(decoded_rest(&part(0)?, format)?, count, part)?;
    pack.index.commits = column(Records::<CommitMeta>::copied(&part(1)?))?;
    pack.index.changes = column(Records::<FileChange>::copied(&part(2)?))?;
    pack.index.subjects = column(Records::<u8>::copied(&part(3)?))?;
    Ok(pack)
}

fn with_short_columns(
    mut pack: Pack,
    count: usize,
    part: impl Fn(usize) -> Result<Vec<u8>, PackError>,
) -> Result<Pack, PackError> {
    pack.arrival = arrivals(&part(4)?).into();
    if count >= SECTIONS_4 {
        pack.parents = ParentTable {
            ends: numbers(&part(5)?).into(),
            parents: numbers(&part(6)?).into(),
        };
    }
    if count >= SECTIONS_5 {
        pack.index.co_authors = co_authors(&part(7)?).into();
    }
    Ok(pack)
}

fn read_pack_2(rest: &[u8]) -> Result<Pack, PackError> {
    let mut payload = Vec::with_capacity(rest.len().saturating_mul(4));
    ZlibDecoder::new(rest).read_to_end(&mut payload)?;
    decoded_rest(&payload, 2)
}

/// Unpacks a pack of any format but 2 from `from` into `to`, its columns laid out to be read in place by `open_unpacked`, every thread taking chunks of it. Returns the bytes written, which may not be on the disk yet: `sync_unpacked` waits for that. A pack of format 2 is `PackError::Format`, to be read whole instead.
pub fn unpack(from: &Path, to: &Path) -> Result<u64, PackError> {
    let file = File::open(from)?;
    let mut head = vec![0u8; MAGIC.len()];
    commitscape_map::read_exact_at(&file, &mut head, 0)?;
    if head.starts_with(MAGIC_2) {
        return Err(PackError::Format(2));
    }
    if head.starts_with(MAGIC) {
        return chunks::unpack(&file, to);
    }
    let (format, sections) = footer(&file)?;
    let part = |i: usize| -> Result<Vec<u8>, PackError> {
        let &(at, packed, raw) = sections
            .get(i)
            .ok_or_else(|| PackError::Decode("a section is missing".into()))?;
        let mut bytes = vec![0u8; usize::try_from(packed).unwrap_or(0)];
        commitscape_map::read_exact_at(&file, &mut bytes, at)?;
        inflate(&bytes, raw)
    };
    let pack = with_short_columns(decoded_rest(&part(0)?, format)?, sections.len(), part)?;
    let rest = tables::rest_of(&pack, format)?;
    let rows = tables::rows_of(&pack, &rest);
    let mut lengths = lengths_of(&rows);
    for (i, &long) in tables::LONG.iter().enumerate() {
        if let (Some(slot), Some(&(_, _, raw))) = (lengths.get_mut(long), sections.get(i + 1)) {
            *slot = raw;
        }
    }
    let laying = Laying::start(to, UNPACKED, 0, &lengths)?;
    for (i, row) in rows.iter().enumerate() {
        if !tables::LONG.contains(&i) {
            row.lay(&laying, i)?;
        }
    }
    for (i, &long) in tables::LONG.iter().enumerate() {
        if let Some(&placed) = sections.get(i + 1) {
            stream(&file, placed, &laying, long)?;
        }
    }
    Ok(laying.finish()?)
}

fn lengths_of(rows: &[Box<dyn tables::Rows + '_>]) -> Vec<u64> {
    rows.iter()
        .zip(&tables::SHAPES)
        .map(|(row, shape)| (row.count() * shape.stride) as u64)
        .collect()
}

fn stream(
    file: &File,
    (at, packed, raw): (u64, u64, u64),
    laying: &Laying,
    section: usize,
) -> Result<(), PackError> {
    let mut reader = BufReader::with_capacity(1 << 16, file);
    reader.seek(SeekFrom::Start(at))?;
    let mut z = ZlibDecoder::new(reader.take(packed));
    let stride = tables::SHAPES.get(section).map_or(1, |s| s.stride);
    let mut buf = vec![0u8; stride << 14];
    let mut written = 0u64;
    loop {
        let mut have = 0;
        while let Some(room) = buf.get_mut(have..).filter(|r| !r.is_empty()) {
            let n = z.read(room)?;
            if n == 0 {
                break;
            }
            have += n;
        }
        let bytes = buf.get(..have).unwrap_or(&[]);
        if bytes.is_empty() {
            break;
        }
        if written + have as u64 > raw || !tables::valid(section, bytes) {
            return Err(PackError::Decode("a record is not one".into()));
        }
        laying.write_at(section, written, bytes)?;
        written += have as u64;
    }
    if written != raw {
        return Err(PackError::Decode(
            "a section is not as long as its table says".into(),
        ));
    }
    Ok(())
}

/// Opens a pack `unpack` laid out, its columns read in place from the file.
pub fn open_unpacked(path: &Path) -> Result<Pack, PackError> {
    let laid = Laid::open(path, UNPACKED).map_err(|e| match e.kind() {
        std::io::ErrorKind::InvalidData => PackError::Decode(e.to_string()),
        _ => PackError::Io(e),
    })?;
    tables::pack_of(&laid.bytes(0)?, &laid)
}

/// Waits until a pack `unpack` laid out is on the disk.
pub fn sync_unpacked(path: &Path) -> std::io::Result<()> {
    File::options().write(true).open(path)?.sync_data()
}

fn arrivals(bytes: &[u8]) -> Vec<Option<i64>> {
    bytes
        .as_chunks::<8>()
        .0
        .iter()
        .map(|&b| Some(i64::from_le_bytes(b)).filter(|&t| t != NO_ARRIVAL))
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::indexing_slicing)]

    use super::*;
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, ScriptedRepo};
    use std::collections::HashMap;

    fn holds(bytes: &[u8], text: &str) -> bool {
        bytes.windows(text.len()).any(|w| w == text.as_bytes())
    }

    fn blob(n: u8) -> Oid {
        let mut b = [0u8; 20];
        b[0] = n;
        Oid(b)
    }

    fn report() -> Report {
        let repo = ScriptedRepo::new()
            .commit(
                1_704_067_200,
                ("Ada", "ada@example.com"),
                &[(b"src/a.rs", Added, blob(1))],
            )
            .commit(
                1_704_153_600,
                ("Bob", "12+bob@users.noreply.github.com"),
                &[(b"src/a.rs", Modified, blob(2))],
            )
            .said("feat: pair on a\n\nCo-authored-by: Ada <ada@example.com>\n");
        let index = match index_from_scratch(&repo) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        Report {
            name: "rocket".into(),
            index,
            anchor: 1_704_200_000,
            span: commitscape_metrics::Span::All,
            options: Options::default(),
            releases: vec![("v1".into(), 1_704_153_600)],
            lines_counted: false,
            accounts: HashMap::from([("ada@example.com".to_string(), "ada".to_string())]),
            known: None,
            avatars: false,
            commit_link: None,
            emails: false,
            mainline: Default::default(),
            arrival: Default::default(),
            release_commits: Vec::new(),
            parents: Default::default(),
            extra: Default::default(),
        }
    }

    #[test]
    fn a_pack_reads_back_as_written_with_no_email_address_in_it() {
        let report = report();
        let mut expected = report.index.clone();
        expected.authors.blank_emails();
        let pack = Pack::of(
            report,
            Reading {
                lineage: 9,
                lines_complete: true,
                lines_mainline: true,
                mainline: vec![24, 24],
                arrival: vec![Some(1), Some(2)],
                release_commits: vec![("v1".into(), "ab".repeat(20))],
                parents: ParentTable {
                    ends: vec![0, 1].into(),
                    parents: vec![0].into(),
                },
            },
        );
        assert_eq!(pack.index, expected);
        assert_eq!(pack.index.co_authors.len(), 1);
        assert_eq!(
            pack.logins,
            vec![(0, "bob".to_string()), (1, "ada".to_string())]
        );
        let mut bytes = Vec::new();
        write_pack(&pack, &mut bytes).expect("written");
        assert!(bytes.starts_with(MAGIC));
        let read = read_pack(&bytes).expect("read");
        assert_eq!(read, pack);
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        std::fs::write(&packed, &bytes).expect("a pack file");
        let written = unpack(&packed, &unpacked).expect("unpacked");
        assert_eq!(written, std::fs::metadata(&unpacked).expect("a file").len());
        sync_unpacked(&unpacked).expect("on the disk");
        let mapped = open_unpacked(&unpacked).expect("opened");
        assert!(mapped.index.commits.is_mapped() && mapped.index.head.is_empty());
        assert!(mapped.index.paths.names.bytes.is_mapped());
        assert_eq!(mapped, pack);
        let payload = std::fs::read(&unpacked).expect("read");
        assert!(!holds(&payload, "@users") && !holds(&payload, "example"));
    }

    fn long_pack(commits: u32) -> Pack {
        let mut pack = Pack::of(report(), Reading::default());
        let one = pack.index.commits[0];
        pack.index.commits = (0..commits)
            .map(|i| CommitMeta {
                time: 1_704_067_200 + i64::from(i) * 60,
                changes_start: i * 3,
                changes_len: 3,
                signature: SignatureId(i % 2),
                subject_start: i * 5,
                subject_len: 5,
                ..one
            })
            .collect();
        pack.index.changes = (0..commits * 3)
            .map(|i| {
                FileChange::new(
                    commitscape_core::FileId(i % 97),
                    commitscape_core::ChangeKind::Modified,
                    (i % 5 != 0).then_some(commitscape_core::LineDelta {
                        added: i % 13,
                        removed: i % 300,
                    }),
                )
            })
            .collect();
        pack.index.subjects = (0..commits * 5).map(|i| (i % 251) as u8).collect();
        pack.arrival = (0..commits)
            .map(|i| (i % 7 != 0).then_some(i64::from(i) * 61))
            .collect::<Vec<_>>()
            .into();
        pack.mainline = (0..commits).map(|i| (i % 3) as u8 * 8).collect();
        pack
    }

    #[test]
    fn a_pack_of_many_chunks_reads_back_and_is_the_same_file_every_time() {
        let pack = long_pack(150_000);
        let mut bytes = Vec::new();
        write_pack(&pack, &mut bytes).expect("written");
        let mut again = Vec::new();
        write_pack(&pack, &mut again).expect("written");
        assert!(bytes == again);
        assert!(read_pack(&bytes).expect("read") == pack);
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        std::fs::write(&packed, &bytes).expect("a pack file");
        unpack(&packed, &unpacked).expect("unpacked");
        assert!(open_unpacked(&unpacked).expect("opened") == pack);
    }

    #[test]
    fn a_pack_written_after_another_is_the_pack_written_alone() {
        let dir = tempfile::tempdir().expect("a folder");
        let earlier = dir.path().join("earlier.pack");
        let write = |pack: &Pack| {
            let mut bytes = Vec::new();
            write_pack(pack, &mut bytes).expect("written");
            bytes
        };
        std::fs::write(&earlier, write(&long_pack(140_000))).expect("a pack file");
        let before = Previous::open(&earlier).expect("a pack of this format");
        let mut now = long_pack(150_000);
        now.anchor += 86_400;
        let mut after = Vec::new();
        write_pack_after(&now, &before, &mut after).expect("written");
        assert!(after == write(&now));
        std::fs::write(&earlier, b"not a pack").expect("written");
        assert!(Previous::open(&earlier).is_none());
        assert!(Previous::open(&dir.path().join("none")).is_none());
    }

    #[test]
    fn a_pack_written_again_with_another_anchor_is_the_pack_written_alone() {
        let dir = tempfile::tempdir().expect("a folder");
        let (earlier, later) = (dir.path().join("a.pack"), dir.path().join("b.pack"));
        let write = |pack: &Pack| {
            let mut bytes = Vec::new();
            write_pack(pack, &mut bytes).expect("written");
            bytes
        };
        let mut pack = long_pack(70_000);
        let first = write(&pack);
        std::fs::write(&earlier, &first).expect("a pack file");
        pack.anchor += 1 << 40;
        write_again(&earlier, &later, pack.anchor).expect("written again");
        assert!(std::fs::read(&later).expect("read") == write(&pack));
        assert!(std::fs::read(&earlier).expect("read") == first);
        std::fs::write(&earlier, b"not a pack").expect("written");
        assert!(write_again(&earlier, &later, 0).is_err());
    }

    #[test]
    fn a_damaged_chunk_of_an_earlier_pack_is_packed_anew() {
        let dir = tempfile::tempdir().expect("a folder");
        let earlier = dir.path().join("earlier.pack");
        let pack = long_pack(70_000);
        let mut bytes = Vec::new();
        write_pack(&pack, &mut bytes).expect("written");
        let mut damaged = bytes.clone();
        for at in (MAGIC.len()..bytes.len() / 2).step_by(1000) {
            damaged[at] ^= 0xff;
        }
        std::fs::write(&earlier, damaged).expect("a pack file");
        let before = Previous::open(&earlier).expect("its table is whole");
        let mut after = Vec::new();
        write_pack_after(&pack, &before, &mut after).expect("written");
        assert!(after == bytes);
    }

    #[test]
    fn a_kept_pack_reads_back_whole_with_its_addresses_in_a_file_of_their_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut pack = Pack::with_addresses(report());
        pack.arrival = vec![Some(1), None].into();
        pack.mainline = vec![24, 24].into();
        keep(&pack, &("a note".to_string(), 3u32), dir.path(), 7).expect("kept");
        let (mut read, note) = kept::<(String, u32)>(dir.path(), 7).expect("read");
        assert_eq!(note, ("a note".to_string(), 3));
        assert!(read.index.commits.is_empty() && read.index.changes.is_empty());
        read.index.commits = pack.index.commits.clone();
        read.index.changes = pack.index.changes.clone();
        read.index.subjects = pack.index.subjects.clone();
        assert_eq!(read, pack);
        let report = std::fs::read(dir.path().join("report")).expect("a file");
        assert!(!holds(&report, "@users") && !holds(&report, "example"));
        let people = std::fs::read(dir.path().join("people")).expect("a file");
        assert!(holds(&people, "ada@example.com"));
        #[cfg(unix)]
        for name in ["report", "people"] {
            use std::os::unix::fs::PermissionsExt;
            let meta = std::fs::metadata(dir.path().join(name)).expect("a file");
            assert_eq!(meta.permissions().mode() & 0o077, 0);
        }
    }

    #[test]
    fn a_kept_pack_of_another_state_or_written_to_since_is_not_read() {
        let dir = tempfile::tempdir().expect("a folder");
        let pack = Pack::with_addresses(report());
        let read = |id| kept::<u32>(dir.path(), id).is_some();
        assert!(!read(7));
        for name in ["report", "people"] {
            keep(&pack, &1u32, dir.path(), 7).expect("kept");
            assert!(read(7) && !read(8));
            let path = dir.path().join(name);
            let bytes = std::fs::read(&path).expect("read");
            std::fs::write(&path, &bytes[..bytes.len() / 2]).expect("cut short");
            assert!(!read(7), "{name} cut short");
            let mut damaged = bytes.clone();
            damaged[bytes.len() - 1] ^= 1;
            std::fs::write(&path, damaged).expect("damaged");
            assert!(!read(7), "{name} damaged");
            std::fs::remove_file(&path).expect("removed");
            assert!(!read(7), "{name} gone");
        }
        keep(&pack, &1u32, dir.path(), 7).expect("kept");
        let people = std::fs::read(dir.path().join("people")).expect("read");
        keep(&pack, &1u32, dir.path(), 8).expect("kept");
        std::fs::write(dir.path().join("people"), people).expect("the other state's");
        assert!(!read(7) && !read(8));
    }

    #[test]
    fn a_damaged_pack_is_refused_and_leaves_no_file() {
        let pack = long_pack(3);
        let mut bytes = Vec::new();
        write_pack(&pack, &mut bytes).expect("written");
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        for at in MAGIC.len()..bytes.len() {
            let mut damaged = bytes.clone();
            damaged[at] ^= 0x10;
            if let Ok(read) = read_pack(&damaged) {
                assert!(read == pack, "byte {at}");
            }
        }
        for len in [
            MAGIC.len(),
            MAGIC.len() + 9,
            bytes.len() / 2,
            bytes.len() - 1,
        ] {
            assert!(read_pack(&bytes[..len]).is_err(), "{len} bytes");
            std::fs::write(&packed, &bytes[..len]).expect("a pack file");
            assert!(unpack(&packed, &unpacked).is_err(), "{len} bytes");
        }
        std::fs::remove_file(&packed).expect("removed");
        assert_eq!(std::fs::read_dir(dir.path()).expect("a folder").count(), 0);
    }

    #[test]
    fn a_pack_written_in_format_5_reads_back_and_unpacks_as_the_same_pack() {
        let mut pack = long_pack(40_000);
        let mut bytes = Vec::new();
        write_pack_5(&mut pack, &mut bytes).expect("written");
        assert!(bytes.starts_with(MAGIC_5));
        let mut want = pack.clone();
        want.format = 5;
        assert!(read_pack(&bytes).expect("read") == want);
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        std::fs::write(&packed, &bytes).expect("a pack file");
        unpack(&packed, &unpacked).expect("unpacked");
        assert!(open_unpacked(&unpacked).expect("opened") == want);
    }

    #[test]
    fn a_pack_written_in_format_2_reads_back_as_the_same_pack_and_unpacks_as_one_of_format_2() {
        let mut pack = Pack::of(
            report(),
            Reading {
                lineage: 9,
                lines_complete: true,
                lines_mainline: true,
                mainline: vec![24, 24],
                arrival: vec![Some(1), Some(2)],
                release_commits: vec![("v1".into(), "ab".repeat(20))],
                parents: ParentTable {
                    ends: vec![0, 1].into(),
                    parents: vec![0].into(),
                },
            },
        );
        let mut bytes = Vec::new();
        write_pack_2(&mut pack, &mut bytes).expect("written");
        assert!(bytes.starts_with(MAGIC_2));
        assert_eq!(pack.format, FORMAT);
        let mut read = read_pack(&bytes).expect("read");
        assert_eq!(read.format, 2);
        read.format = FORMAT;
        read.parents = pack.parents.clone();
        assert!(read.index.co_authors.is_empty());
        read.index.co_authors = pack.index.co_authors.clone();
        assert_eq!(read, pack);
        let dir = tempfile::tempdir().expect("a folder");
        let packed = dir.path().join("a.pack");
        std::fs::write(&packed, &bytes).expect("a pack file");
        assert!(matches!(
            unpack(&packed, &dir.path().join("a.unpacked")),
            Err(PackError::Format(2))
        ));
        assert_eq!(FORMATS_READ, [2, 3, 4, 5, 6]);
    }

    #[test]
    fn a_pack_written_in_format_3_reads_back_and_unpacks_without_the_parents() {
        let mut pack = Pack::of(
            report(),
            Reading {
                lineage: 9,
                parents: ParentTable {
                    ends: vec![0, 1].into(),
                    parents: vec![0].into(),
                },
                ..Reading::default()
            },
        );
        let mut bytes = Vec::new();
        write_pack_3(&mut pack, &mut bytes).expect("written");
        assert!(bytes.starts_with(MAGIC_3));
        let mut want = pack.clone();
        want.format = 3;
        want.parents = ParentTable::default();
        want.index.co_authors.clear();
        assert_eq!(read_pack(&bytes).expect("read"), want);
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        std::fs::write(&packed, &bytes).expect("a pack file");
        unpack(&packed, &unpacked).expect("unpacked");
        assert_eq!(open_unpacked(&unpacked).expect("opened"), want);
    }

    #[test]
    fn a_pack_written_in_format_4_reads_back_and_unpacks_without_the_co_authors() {
        let mut pack = Pack::of(
            report(),
            Reading {
                lineage: 9,
                parents: ParentTable {
                    ends: vec![0, 1].into(),
                    parents: vec![0].into(),
                },
                ..Reading::default()
            },
        );
        assert!(!pack.index.co_authors.is_empty());
        let mut bytes = Vec::new();
        write_pack_4(&mut pack, &mut bytes).expect("written");
        assert!(bytes.starts_with(MAGIC_4));
        let mut want = pack.clone();
        want.format = 4;
        want.index.co_authors.clear();
        assert_eq!(read_pack(&bytes).expect("read"), want);
        let dir = tempfile::tempdir().expect("a folder");
        let (packed, unpacked) = (dir.path().join("a.pack"), dir.path().join("a.unpacked"));
        std::fs::write(&packed, &bytes).expect("a pack file");
        unpack(&packed, &unpacked).expect("unpacked");
        assert_eq!(open_unpacked(&unpacked).expect("opened"), want);
    }

    #[test]
    fn anything_else_is_not_a_pack() {
        assert!(matches!(read_pack(b"PK\x03\x04"), Err(PackError::NotAPack)));
        let mut bytes = MAGIC.to_vec();
        bytes.extend_from_slice(b"garbage");
        assert!(read_pack(&bytes).is_err());
    }
}
