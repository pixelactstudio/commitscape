use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use commitscape_map::Laying;
use serde::{Deserialize, Serialize};
use xxhash_rust::xxh3::{xxh3_64, xxh3_64_with_seed};

use super::planes::Planes;
use super::tables::{self, Rows, SECTIONS, SHAPES};
use super::{lengths_of, Pack, PackError, FORMAT, MAGIC, UNPACKED};

const END: &[u8; 8] = b"CSPKEND6";

const TAIL: usize = 20;

const CHUNK_RECORDS: usize = 1 << 16;

const CHUNK_BYTES: usize = 1 << 20;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
struct Chunk {
    at: u64,
    len: u32,
    hash: u64,
    sum: u64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Table {
    format: u32,
    lengths: Vec<u64>,
    chunks: Vec<Vec<Chunk>>,
}

fn bad(why: &str) -> PackError {
    PackError::Decode(why.to_string())
}

fn stride_of(section: usize) -> usize {
    SHAPES.get(section).map_or(1, |s| s.stride)
}

fn records_in(section: usize) -> usize {
    CHUNK_RECORDS.max(CHUNK_BYTES / stride_of(section))
}

fn chunk_bytes(section: usize) -> u64 {
    (records_in(section) * stride_of(section)) as u64
}

fn hash_of(section: usize, records: &[u8]) -> u64 {
    xxh3_64_with_seed(records, section as u64)
}

/// Bytes a pack is read from: a file, or a pack held in memory.
trait Source: Sync {
    fn size(&self) -> Result<u64, PackError>;
    fn read(&self, at: u64, into: &mut [u8]) -> Result<(), PackError>;
}

impl Source for File {
    fn size(&self) -> Result<u64, PackError> {
        Ok(self.metadata()?.len())
    }

    fn read(&self, at: u64, into: &mut [u8]) -> Result<(), PackError> {
        Ok(commitscape_map::read_exact_at(self, into, at)?)
    }
}

impl Source for &[u8] {
    fn size(&self) -> Result<u64, PackError> {
        Ok(self.len() as u64)
    }

    fn read(&self, at: u64, into: &mut [u8]) -> Result<(), PackError> {
        let from = usize::try_from(at)
            .ok()
            .and_then(|at| self.get(at..at.checked_add(into.len())?))
            .ok_or_else(|| bad("a chunk lies outside the pack"))?;
        into.copy_from_slice(from);
        Ok(())
    }
}

fn table_of(from: &impl Source) -> Result<Table, PackError> {
    let size = from.size()?;
    let end = size
        .checked_sub(TAIL as u64)
        .filter(|&end| end >= MAGIC.len() as u64)
        .ok_or(PackError::NotAPack)?;
    let mut tail = [0u8; TAIL];
    from.read(end, &mut tail)?;
    let (hash, rest) = tail
        .split_first_chunk::<8>()
        .ok_or_else(|| bad("the pack is cut short"))?;
    let (len, mark) = rest
        .split_first_chunk::<4>()
        .ok_or_else(|| bad("the pack is cut short"))?;
    if mark != END {
        return Err(bad("the pack is cut short"));
    }
    let len = u32::from_le_bytes(*len);
    let at = end
        .checked_sub(u64::from(len))
        .ok_or_else(|| bad("the table does not fit the pack"))?;
    let mut bytes = vec![0u8; len as usize];
    from.read(at, &mut bytes)?;
    if hash_of(0, &bytes) != u64::from_le_bytes(*hash) {
        return Err(bad("the table is damaged"));
    }
    let format: u32 = super::decoded(&bytes)?;
    if format != FORMAT {
        return Err(PackError::Format(format));
    }
    let table: Table = super::decoded(&bytes)?;
    let adds_up = table.lengths.len() == SECTIONS
        && table.chunks.len() == SECTIONS
        && table
            .lengths
            .iter()
            .zip(&table.chunks)
            .enumerate()
            .all(|(s, (len, chunks))| {
                len.is_multiple_of(stride_of(s) as u64)
                    && chunks.len() as u64 == len.div_ceil(chunk_bytes(s))
                    && chunks
                        .iter()
                        .all(|c| c.at.checked_add(u64::from(c.len)).is_some_and(|to| to <= at))
            });
    if !adds_up {
        return Err(bad("the table does not add up"));
    }
    Ok(table)
}

struct Worker {
    planes: Planes,
    records: Vec<u8>,
    packed: Vec<u8>,
}

impl Worker {
    fn new() -> Worker {
        Worker {
            planes: Planes::new(),
            records: Vec::new(),
            packed: Vec::new(),
        }
    }
}

struct Taking<'t, T, F> {
    next: usize,
    early: BTreeMap<usize, T>,
    take: &'t mut F,
    failed: Option<PackError>,
}

/// Does `jobs` pieces of work on every thread there is, each thread keeping its own buffers, and takes what they made one at a time in the order of the jobs.
fn on_every_thread<T: Send, F: FnMut(T) -> Result<(), PackError> + Send>(
    jobs: usize,
    work: impl Fn(&mut Worker, usize) -> Result<T, PackError> + Sync,
    take: &mut F,
) -> Result<(), PackError> {
    let next = AtomicUsize::new(0);
    let taking = Mutex::new(Taking {
        next: 0,
        early: BTreeMap::new(),
        take,
        failed: None,
    });
    let lost = || bad("a thread stopped halfway");
    rayon::scope(|s| {
        for _ in 0..rayon::current_num_threads().min(jobs) {
            s.spawn(|_| {
                let mut worker = Worker::new();
                loop {
                    let job = next.fetch_add(1, Ordering::Relaxed);
                    if job >= jobs {
                        return;
                    }
                    let made = work(&mut worker, job);
                    let Ok(mut t) = taking.lock() else {
                        return;
                    };
                    if t.failed.is_some() {
                        return;
                    }
                    let taken = made.and_then(|made| {
                        t.early.insert(job, made);
                        loop {
                            let at = t.next;
                            let Some(made) = t.early.remove(&at) else {
                                return Ok(());
                            };
                            (t.take)(made)?;
                            t.next += 1;
                        }
                    });
                    if let Err(e) = taken {
                        t.failed = Some(e);
                        return;
                    }
                }
            });
        }
    });
    let done = taking.into_inner().map_err(|_| lost())?;
    match done.failed {
        Some(e) => Err(e),
        None if done.next < jobs => Err(lost()),
        None => Ok(()),
    }
}

struct Made {
    section: usize,
    hash: u64,
    bytes: Vec<u8>,
}

/// A pack being written: where the next chunk goes, and the table of those before it.
struct Writing<'o, W: Write> {
    out: &'o mut W,
    at: u64,
    table: Table,
}

impl<W: Write> Writing<'_, W> {
    fn put(&mut self, made: &Made) -> Result<(), PackError> {
        self.out.write_all(&made.bytes)?;
        let len = u32::try_from(made.bytes.len()).map_err(|e| PackError::Encode(e.to_string()))?;
        if let Some(chunks) = self.table.chunks.get_mut(made.section) {
            chunks.push(Chunk {
                at: self.at,
                len,
                hash: made.hash,
                sum: xxh3_64(&made.bytes),
            });
        }
        self.at += u64::from(len);
        Ok(())
    }

    fn finish(self) -> Result<(), PackError> {
        let bytes = bincode::serde::encode_to_vec(&self.table, super::config())
            .map_err(|e| PackError::Encode(e.to_string()))?;
        let len = u32::try_from(bytes.len()).map_err(|e| PackError::Encode(e.to_string()))?;
        self.out.write_all(&bytes)?;
        self.out.write_all(&hash_of(0, &bytes).to_le_bytes())?;
        self.out.write_all(&len.to_le_bytes())?;
        self.out.write_all(END)?;
        Ok(())
    }
}

/// An earlier pack whose chunks a new one may take as they are.
pub struct Previous {
    file: File,
    chunks: HashMap<u64, Chunk>,
}

impl Previous {
    /// Opens an earlier pack; None when it is not one of this format, or cannot be read.
    pub fn open(path: &Path) -> Option<Previous> {
        let file = File::open(path).ok()?;
        let chunks = table_of(&file)
            .ok()?
            .chunks
            .into_iter()
            .flatten()
            .map(|c| (c.hash, c))
            .collect();
        Some(Previous { file, chunks })
    }
}

fn chunks_of(row: &dyn Rows, section: usize) -> impl Iterator<Item = (usize, usize)> {
    (0..row.count().div_ceil(records_in(section))).map(move |at| (section, at))
}

/// Writes a pack of format 6, chunk by chunk in the order of its sections, but for the first, which holds the anchor and comes last.
pub(super) fn write(
    pack: &Pack,
    before: Option<&Previous>,
    out: &mut (impl Write + Send),
) -> Result<(), PackError> {
    let rest = tables::rest_of(pack, FORMAT)?;
    let rows = tables::rows_of(pack, &rest);
    let sections = rows.iter().enumerate();
    let jobs: Vec<(usize, usize)> = sections
        .clone()
        .skip(1)
        .chain(sections.take(1))
        .flat_map(|(s, row)| chunks_of(row.as_ref(), s))
        .collect();
    out.write_all(MAGIC)?;
    let mut writing = Writing {
        out,
        at: MAGIC.len() as u64,
        table: Table {
            format: FORMAT,
            lengths: lengths_of(&rows),
            chunks: vec![Vec::new(); SECTIONS],
        },
    };
    on_every_thread(
        jobs.len(),
        |worker, job| {
            let &(section, chunk) = jobs.get(job).ok_or_else(|| bad("no such chunk"))?;
            let row = rows.get(section).ok_or_else(|| bad("no such section"))?;
            packed(worker, row.as_ref(), section, chunk, before)
        },
        &mut |made: Made| writing.put(&made),
    )?;
    writing.finish()
}

/// Writes the pack of format 6 at `before` again at `to` with another anchor and nothing else changed: its columns' chunks are copied as they lie, and only what it holds beside them is packed anew.
pub fn write_again(before: &Path, to: &Path, anchor: i64) -> Result<(), PackError> {
    let from = File::open(before)?;
    let mut table = table_of(&from)?;
    let mut worker = Worker::new();
    let mut rest = Vec::new();
    for chunk in 0..table.chunks.first().map_or(0, Vec::len) {
        let (_, records) = unpacked(&mut worker, &from, &table, 0, chunk)?;
        rest.extend_from_slice(records);
    }
    let old = table
        .chunks
        .first_mut()
        .map(std::mem::take)
        .unwrap_or_default();
    let at = old
        .first()
        .map(|c| c.at)
        .ok_or_else(|| bad("the pack has no first section"))?;
    if table
        .chunks
        .iter()
        .flatten()
        .any(|c| c.at + u64::from(c.len) > at)
    {
        return Err(bad("the pack's first section is not its last"));
    }
    let rest = tables::anchored(&rest, anchor)?;
    if let Some(len) = table.lengths.first_mut() {
        *len = rest.len() as u64;
    }
    std::fs::copy(before, to)?;
    let file = std::fs::OpenOptions::new().write(true).open(to)?;
    file.set_len(at)?;
    let mut out = BufWriter::new(file);
    out.seek(SeekFrom::Start(at))?;
    let mut writing = Writing {
        out: &mut out,
        at,
        table,
    };
    let row = tables::Text(&rest);
    for (section, chunk) in chunks_of(&row, 0) {
        writing.put(&packed(&mut worker, &row, section, chunk, None)?)?;
    }
    writing.finish()?;
    out.flush()?;
    Ok(())
}

fn packed(
    worker: &mut Worker,
    row: &dyn Rows,
    section: usize,
    chunk: usize,
    before: Option<&Previous>,
) -> Result<Made, PackError> {
    let shape = SHAPES
        .get(section)
        .ok_or_else(|| bad("no such section"))?;
    let each = records_in(section);
    let from = chunk * each;
    let to = (from + each).min(row.count());
    worker.records.clear();
    row.fill(from, to, &mut worker.records);
    let hash = hash_of(section, &worker.records);
    if let Some((before, held)) = before.and_then(|b| Some((b, b.chunks.get(&hash)?))) {
        let mut bytes = vec![0u8; held.len as usize];
        before.file.read(held.at, &mut bytes)?;
        if xxh3_64(&bytes) == held.sum {
            return Ok(Made {
                section,
                hash,
                bytes,
            });
        }
    }
    worker.packed.clear();
    worker
        .planes
        .pack(shape, &mut worker.records, &mut worker.packed)?;
    Ok(Made {
        section,
        hash,
        bytes: worker.packed.as_slice().to_vec(),
    })
}

fn unpacked<'w>(
    worker: &'w mut Worker,
    from: &impl Source,
    table: &Table,
    section: usize,
    chunk: usize,
) -> Result<(u64, &'w mut Vec<u8>), PackError> {
    let shape = SHAPES
        .get(section)
        .ok_or_else(|| bad("no such section"))?;
    let (Some(&length), Some(&held)) = (
        table.lengths.get(section),
        table.chunks.get(section).and_then(|c| c.get(chunk)),
    ) else {
        return Err(bad("no such chunk"));
    };
    let at = chunk as u64 * chunk_bytes(section);
    let len = length.saturating_sub(at).min(chunk_bytes(section));
    let len = usize::try_from(len).map_err(|e| PackError::Decode(e.to_string()))?;
    worker.packed.resize(held.len as usize, 0);
    from.read(held.at, &mut worker.packed)?;
    if !worker
        .planes
        .unpack(shape, &worker.packed, len, &mut worker.records)
        || hash_of(section, &worker.records) != held.hash
    {
        return Err(bad("a chunk is damaged"));
    }
    if !tables::valid(section, &worker.records) {
        return Err(bad("a record is not one"));
    }
    Ok((at, &mut worker.records))
}

fn jobs_of(table: &Table) -> Vec<(usize, usize)> {
    table
        .chunks
        .iter()
        .enumerate()
        .flat_map(|(s, chunks)| (0..chunks.len()).map(move |at| (s, at)))
        .collect()
}

/// Reads a pack of format 6 whole into memory.
pub(super) fn read(bytes: &[u8]) -> Result<Pack, PackError> {
    let table = table_of(&bytes)?;
    let jobs = jobs_of(&table);
    let mut sections: Vec<Vec<u8>> = vec![Vec::new(); SECTIONS];
    on_every_thread(
        jobs.len(),
        |worker, job| {
            let &(section, chunk) = jobs.get(job).ok_or_else(|| bad("no such chunk"))?;
            let (_, records) = unpacked(worker, &bytes, &table, section, chunk)?;
            Ok((section, std::mem::take(records)))
        },
        &mut |(section, records): (usize, Vec<u8>)| {
            if let Some(held) = sections.get_mut(section) {
                held.extend_from_slice(&records);
            }
            Ok(())
        },
    )?;
    let rest = sections
        .first_mut()
        .map(std::mem::take)
        .ok_or_else(|| bad("the pack has no sections"))?;
    tables::pack_of(&rest, &sections)
}

/// Unpacks a pack of format 6 into a file its columns are read in place from.
pub(super) fn unpack(from: &File, to: &Path) -> Result<u64, PackError> {
    let table = table_of(from)?;
    let jobs = jobs_of(&table);
    let laying = Laying::start(to, UNPACKED, 0, &table.lengths)?;
    on_every_thread(
        jobs.len(),
        |worker, job| {
            let &(section, chunk) = jobs.get(job).ok_or_else(|| bad("no such chunk"))?;
            let (at, records) = unpacked(worker, from, &table, section, chunk)?;
            Ok(laying.write_at(section, at, records)?)
        },
        &mut |()| Ok(()),
    )?;
    Ok(laying.finish()?)
}
