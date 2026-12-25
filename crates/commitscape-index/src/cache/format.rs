use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write as _};
use std::path::{Path, PathBuf};

use commitscape_core::{
    AuthorTable, CoAuthor, CommitMeta, FileChange, FileHistory, HeadFile, HistorySpan, Index,
    Month, Oid, PathTable, RepoIdentity, Slab, SCHEMA_VERSION,
};
use commitscape_map::{in_large_pages, Records};
use serde::{Deserialize, Serialize};
use xxhash_rust::xxh3::{xxh3_64, Xxh3};

use crate::head_pass::ClassifyContext;
use crate::threads::{of_each, sort_on_threads};

const HEAD_MAGIC: [u8; 8] = *b"CSCAPEH\x02";
const DATA_MAGIC: [u8; 8] = *b"CSCAPED\x02";
const POINTER_FILE: &str = "index.current";
const GENERATIONS_FILE: &str = "index.generations";
const GENERATIONS_KEPT: usize = 512;
const LOCK_FILE: &str = "index.lock";
const MAX_ID_RUNS: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Unusable {
    Missing,
    OtherSchema,
    Damaged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Extent {
    pub offset: u64,
    pub len: u64,
    pub checksum: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct BlockEntry {
    pub month: Month,
    pub commits: u32,
    pub changes: u32,
    pub extent: Extent,
}

#[derive(Debug)]
pub(super) struct Head {
    pub schema_version: u32,
    pub generation: u64,
    pub lineage: u64,
    pub repo: RepoIdentity,
    pub refs_fingerprint: u64,
    pub mailmap_fingerprint: u64,
    pub frontier: Vec<Oid>,
    pub history_truncated: bool,
    pub span: HistorySpan,
    pub paths: PathTable,
    pub authors: AuthorTable,
    pub co_authors: Vec<CoAuthor>,
    pub head: Vec<HeadFile>,
    pub file_history: Vec<FileHistory>,
    pub head_commit: Option<Oid>,
    pub classify: ClassifyContext,
    pub data_file: String,
    pub blocks: Vec<BlockEntry>,
    pub id_runs: Vec<Extent>,
}

/// What a head says besides the tables of the Index.
#[derive(Serialize, Deserialize)]
pub(super) struct HeadMeta {
    schema_version: u32,
    generation: u64,
    lineage: u64,
    repo: RepoIdentity,
    refs_fingerprint: u64,
    mailmap_fingerprint: u64,
    frontier: Vec<Oid>,
    history_truncated: bool,
    span: HistorySpan,
    head_commit: Option<Oid>,
    classify: ClassifyContext,
    data_file: String,
    blocks: Vec<BlockEntry>,
    id_runs: Vec<Extent>,
}

type Job<'j> = Box<dyn FnOnce() -> std::io::Result<Vec<u8>> + Send + 'j>;

fn encoded(part: &impl Serialize) -> std::io::Result<Vec<u8>> {
    bincode::serde::encode_to_vec(part, config())
        .map_err(|e| std::io::Error::other(e.to_string()))
}

fn encode_head(
    meta: &HeadMeta,
    index: &Index,
    beside: impl FnOnce() -> std::io::Result<()> + Send,
) -> std::io::Result<Vec<Vec<u8>>> {
    let people = (&index.authors, &index.co_authors);
    let files = (&index.head, &index.file_history);
    let jobs: Vec<Job<'_>> = vec![
        Box::new(|| encoded(meta)),
        Box::new(|| encoded(&index.paths)),
        Box::new(|| encoded(&people)),
        Box::new(|| encoded(&files)),
        Box::new(|| beside().map(|()| Vec::new())),
    ];
    let sections = of_each(jobs, |job| job()).into_iter();
    let mut sections = sections.collect::<std::io::Result<Vec<Vec<u8>>>>()?;
    sections.pop();
    Ok(sections)
}

fn sections(mut payload: &[u8]) -> Result<[&[u8]; 4], Unusable> {
    let mut out: [&[u8]; 4] = [&[]; 4];
    for slot in &mut out {
        let (len, rest) = payload.split_at_checked(8).ok_or(Unusable::Damaged)?;
        let len = u64::from_le_bytes(len.try_into().map_err(|_| Unusable::Damaged)?) as usize;
        let (section, rest) = rest.split_at_checked(len).ok_or(Unusable::Damaged)?;
        *slot = section;
        payload = rest;
    }
    Ok(out)
}

fn decode<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, Unusable> {
    bincode::serde::decode_from_slice(bytes, config())
        .map(|(v, _)| v)
        .map_err(|_| Unusable::Damaged)
}

fn joined<T>(r: std::thread::Result<Result<T, Unusable>>) -> Result<T, Unusable> {
    r.unwrap_or(Err(Unusable::Damaged))
}

fn decode_head(payload: &[u8]) -> Result<Head, Unusable> {
    let [meta, paths, authors, files] = sections(payload)?;
    let version: u32 = decode(meta)?;
    if version != SCHEMA_VERSION {
        return Err(Unusable::OtherSchema);
    }
    let meta: HeadMeta = decode(meta)?;
    let (paths, authors, files) = if crate::threads::threads(3) > 1 {
        std::thread::scope(|s| {
            let paths = s.spawn(|| decode::<PathTable>(paths));
            let authors = s.spawn(|| decode::<(AuthorTable, Vec<CoAuthor>)>(authors));
            let files = decode::<(Vec<HeadFile>, Vec<FileHistory>)>(files);
            (joined(paths.join()), joined(authors.join()), files)
        })
    } else {
        (
            decode::<PathTable>(paths),
            decode::<(AuthorTable, Vec<CoAuthor>)>(authors),
            decode::<(Vec<HeadFile>, Vec<FileHistory>)>(files),
        )
    };
    let (authors, co_authors) = authors?;
    let (head, file_history) = files?;
    Ok(Head {
        schema_version: meta.schema_version,
        generation: meta.generation,
        lineage: meta.lineage,
        repo: meta.repo,
        refs_fingerprint: meta.refs_fingerprint,
        mailmap_fingerprint: meta.mailmap_fingerprint,
        frontier: meta.frontier,
        history_truncated: meta.history_truncated,
        span: meta.span,
        paths: paths?,
        authors,
        co_authors,
        head,
        file_history,
        head_commit: meta.head_commit,
        classify: meta.classify,
        data_file: meta.data_file,
        blocks: meta.blocks,
        id_runs: meta.id_runs,
    })
}

#[derive(Serialize, Deserialize)]
struct Block {
    commits: Vec<CommitMeta>,
    changes: Vec<FileChange>,
    #[serde(with = "serde_bytes")]
    subjects: Vec<u8>,
}

#[derive(Debug, Default)]
pub(super) struct Decoded {
    pub commits: Vec<CommitMeta>,
    pub changes: Vec<FileChange>,
    pub subjects: Vec<u8>,
}

fn config() -> bincode::config::Configuration {
    bincode::config::standard()
}

fn head_path(dir: &Path, generation: u64) -> PathBuf {
    dir.join(format!("{generation:016x}.head"))
}

fn current_generation(dir: &Path) -> Result<u64, Unusable> {
    let text = match std::fs::read_to_string(dir.join(POINTER_FILE)) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(Unusable::Missing),
        Err(_) => return Err(Unusable::Damaged),
    };
    u64::from_str_radix(text.trim(), 16).map_err(|_| Unusable::Damaged)
}

pub(super) fn read_head(dir: &Path) -> Result<Head, Unusable> {
    let generation = current_generation(dir)?;
    let file = mapped(&head_path(dir, generation))?;
    let (magic, rest) = file.get().split_at_checked(8).ok_or(Unusable::Damaged)?;
    if magic != HEAD_MAGIC {
        return Err(Unusable::Damaged);
    }
    let (sum, payload) = rest.split_at_checked(8).ok_or(Unusable::Damaged)?;
    let sum = u64::from_le_bytes(sum.try_into().map_err(|_| Unusable::Damaged)?);
    if sum != xxh3_64(payload) {
        return Err(Unusable::Damaged);
    }
    let head = decode_head(payload)?;
    if head.generation != generation {
        return Err(Unusable::Damaged);
    }
    Ok(head)
}

fn mapped(path: &Path) -> Result<Records<u8>, Unusable> {
    let file = File::open(path).map_err(|_| Unusable::Damaged)?;
    let len = file.metadata().map_err(|_| Unusable::Damaged)?.len();
    Records::open(&file, 0, len as usize).map_err(|_| Unusable::Damaged)
}

fn part<'f>(file: &'f Records<u8>, extent: &Extent) -> Result<&'f [u8], Unusable> {
    let upto = extent.offset.checked_add(extent.len).ok_or(Unusable::Damaged)?;
    let bytes = file.get().get(extent.offset as usize..upto as usize);
    let is_whole = |bytes: &&[u8]| xxh3_64(bytes) == extent.checksum;
    bytes.filter(is_whole).ok_or(Unusable::Damaged)
}

fn read_extents(dir: &Path, data_file: &str, extents: &[Extent]) -> Result<Vec<Vec<u8>>, Unusable> {
    if extents.is_empty() {
        return Ok(Vec::new());
    }
    let file = mapped(&dir.join(data_file))?;
    extents
        .iter()
        .map(|e| part(&file, e).map(<[u8]>::to_vec))
        .collect()
}

pub(super) fn read_blocks(
    dir: &Path,
    data_file: &str,
    entries: &[BlockEntry],
) -> Result<Decoded, Unusable> {
    if entries.is_empty() {
        return Ok(Decoded::default());
    }
    let file = mapped(&dir.join(data_file))?;
    let blocks = of_each(entries.iter().collect(), |entry: &BlockEntry| {
        read_block(entry, part(&file, &entry.extent)?)
    });
    let blocks: Vec<Block> = blocks.into_iter().collect::<Result<_, _>>()?;
    let total = |len: fn(&Block) -> usize| blocks.iter().map(len).sum::<usize>();
    let mut out = Decoded {
        commits: Vec::with_capacity(total(|b| b.commits.len())),
        changes: Vec::with_capacity(total(|b| b.changes.len())),
        subjects: Vec::with_capacity(total(|b| b.subjects.len())),
    };
    in_large_pages(&mut out.commits);
    in_large_pages(&mut out.changes);
    in_large_pages(&mut out.subjects);
    for block in blocks {
        let base = out.changes.len() as u32;
        let subject_base = out.subjects.len() as u32;
        out.commits.extend(block.commits.into_iter().map(|mut c| {
            c.changes_start += base;
            c.subject_start += subject_base;
            c
        }));
        out.changes.extend(block.changes);
        out.subjects.extend(block.subjects);
    }
    Ok(out)
}

fn read_block(entry: &BlockEntry, bytes: &[u8]) -> Result<Block, Unusable> {
    let block: Block = decode(bytes)?;
    let (changes, subjects) = (u64::from(entry.changes), block.subjects.len() as u64);
    let whole = block.commits.len() == entry.commits as usize
        && block.changes.len() == entry.changes as usize
        && block.commits.iter().all(|c| {
            c.changes_start as u64 + c.changes_len as u64 <= changes
                && c.subject_start as u64 + c.subject_len as u64 <= subjects
        });
    whole.then_some(block).ok_or(Unusable::Damaged)
}

pub(super) struct SortedIds {
    runs: Vec<Vec<u8>>,
}

impl SortedIds {
    pub fn run_of(ids: impl Iterator<Item = Oid>) -> Vec<u8> {
        let mut ids: Vec<[u8; 20]> = ids.map(|id| id.0).collect();
        sort_on_threads(&mut ids);
        ids.concat()
    }

    fn merged_with(&self, more: &[u8]) -> Vec<u8> {
        let mut all: Vec<&[u8; 20]> = self
            .runs
            .iter()
            .flat_map(|r| r.as_chunks::<20>().0)
            .chain(more.as_chunks::<20>().0)
            .collect();
        all.sort_unstable();
        all.into_iter().flatten().copied().collect()
    }
}

fn run_contains(run: &[u8], id: &[u8; 20]) -> bool {
    let (mut lo, mut hi) = (0usize, run.len() / 20);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        match run.get(mid * 20..mid * 20 + 20) {
            Some(probe) if probe < id.as_slice() => lo = mid + 1,
            Some(probe) if probe > id.as_slice() => hi = mid,
            Some(_) => return true,
            None => return false,
        }
    }
    false
}

impl crate::source::Indexed for SortedIds {
    fn contains(&self, id: &Oid) -> bool {
        self.runs.iter().any(|run| run_contains(run, &id.0))
    }

    fn is_empty(&self) -> bool {
        self.runs.iter().all(Vec::is_empty)
    }
}

pub(super) fn read_ids(dir: &Path, head: &Head) -> Result<SortedIds, Unusable> {
    let runs = read_extents(dir, &head.data_file, &head.id_runs)?;
    if runs.iter().any(|r| r.len() % 20 != 0) {
        return Err(Unusable::Damaged);
    }
    Ok(SortedIds { runs })
}

/// The commits of one month, encoded: the month, how many commits and changes it has, and its bytes.
pub(super) type Fresh = (Month, u32, u32, Vec<u8>);

/// Encodes the commits of an Index month by month, those of the wanted months.
pub(super) fn encode_blocks(index: &Index, is_wanted: impl Fn(Month) -> bool) -> Vec<Fresh> {
    let (changes, subjects) = (&index.changes, &index.subjects);
    let mut runs: Vec<(Month, &[CommitMeta])> = Vec::new();
    let mut left: &[CommitMeta] = &index.commits;
    while let Some(first) = left.first() {
        let month = Month::of(first.time);
        let len = left.partition_point(|c| Month::of(c.time) <= month);
        let (run, rest) = left.split_at(len.max(1));
        if is_wanted(month) {
            runs.push((month, run));
        }
        left = rest;
    }
    of_each(runs, |(month, run)| {
        let mut block = Block {
            commits: Vec::with_capacity(run.len()),
            changes: Vec::new(),
            subjects: Vec::new(),
        };
        for c in run {
            let slice = changes.get(c.changes()).unwrap_or(&[]);
            let text = subjects.get(c.subject()).unwrap_or(&[]);
            let mut local = *c;
            local.changes_start = block.changes.len() as u32;
            block.changes.extend_from_slice(slice);
            local.subject_start = block.subjects.len() as u32;
            local.subject_len = text.len() as u8;
            block.subjects.extend_from_slice(text);
            block.commits.push(local);
        }
        let (n_commits, n_changes) = (block.commits.len() as u32, block.changes.len() as u32);
        let bytes = bincode::serde::encode_to_vec(&block, config()).unwrap_or_default();
        (month, n_commits, n_changes, bytes)
    })
}

pub(super) struct Previous {
    pub data_file: String,
    pub blocks: Vec<BlockEntry>,
    pub id_runs: Vec<Extent>,
    pub ids: SortedIds,
}

pub(super) struct Writing<'a> {
    pub head: HeadMeta,
    pub index: &'a Index,
    pub previous: Option<Previous>,
    pub fresh: Vec<Fresh>,
    pub new_ids: Vec<u8>,
    pub dir: &'a Path,
}

struct WriteLock(File);

impl Drop for WriteLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

fn lock(dir: &Path) -> std::io::Result<WriteLock> {
    let f = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK_FILE))?;
    f.try_lock()
        .map_err(|_| std::io::Error::other("another process is writing this cache"))?;
    Ok(WriteLock(f))
}

pub(super) fn write(w: Writing<'_>) -> std::io::Result<u64> {
    std::fs::create_dir_all(w.dir)?;
    let _lock = lock(w.dir)?;
    let mut head = w.head;
    head.generation = new_generation();
    head.schema_version = SCHEMA_VERSION;

    let appendable = w.previous.as_ref().filter(|p| {
        let live: u64 = p.blocks.iter().map(|b| b.extent.len).sum::<u64>()
            + p.id_runs.iter().map(|e| e.len).sum::<u64>();
        std::fs::metadata(w.dir.join(&p.data_file))
            .map(|m| m.len() <= 2 * live.max(1 << 20))
            .unwrap_or(false)
    });

    let (kept, merged);
    let (file, body) = match appendable {
        Some(prev) => {
            let mut file = std::fs::OpenOptions::new()
                .append(true)
                .open(w.dir.join(&prev.data_file))?;
            let mut body = Body {
                at: file.seek(SeekFrom::End(0))?,
                parts: Vec::new(),
            };
            head.data_file = prev.data_file.clone();
            head.blocks = prev.blocks.clone();
            append_blocks(&mut body, &w.fresh, &mut head.blocks);
            head.id_runs = prev.id_runs.clone();
            if prev.id_runs.len() >= MAX_ID_RUNS {
                merged = prev.ids.merged_with(&w.new_ids);
                head.id_runs = vec![body.append(&merged)];
            } else if !w.new_ids.is_empty() {
                head.id_runs.push(body.append(&w.new_ids));
            }
            (file, body)
        }
        None => {
            let name = format!("{:016x}.data", head.generation);
            let file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(w.dir.join(&name))?;
            let mut body = Body {
                at: 0,
                parts: Vec::new(),
            };
            body.append(&DATA_MAGIC);
            head.data_file = name;
            head.blocks = Vec::new();
            let mut ids = &w.new_ids;
            if let Some(prev) = &w.previous {
                let extents: Vec<Extent> = prev.blocks.iter().map(|b| b.extent).collect();
                kept = read_extents(w.dir, &prev.data_file, &extents)
                    .map_err(|_| std::io::Error::other("the previous data file is damaged"))?;
                for (entry, bytes) in prev.blocks.iter().zip(&kept) {
                    let extent = body.append(bytes);
                    head.blocks.push(BlockEntry { extent, ..*entry });
                }
                merged = prev.ids.merged_with(&w.new_ids);
                ids = &merged;
            }
            append_blocks(&mut body, &w.fresh, &mut head.blocks);
            head.id_runs = vec![body.append(ids)];
            (file, body)
        }
    };

    let sections = encode_head(&head, w.index, || body.write_to(file))?;
    let len_of = |section: &Vec<u8>| (section.len() as u64).to_le_bytes();
    let lens: Vec<[u8; 8]> = sections.iter().map(len_of).collect();
    let mut sum = Xxh3::new();
    let mut payload: Vec<&[u8]> = Vec::new();
    for (len, section) in lens.iter().zip(&sections) {
        payload.extend([len.as_slice(), section.as_slice()]);
        sum.update(len);
        sum.update(section);
    }
    let sum = sum.digest().to_le_bytes();
    let head_file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(head_path(w.dir, head.generation))?;
    let whole = Body {
        at: 0,
        parts: [HEAD_MAGIC.as_slice(), sum.as_slice()]
            .into_iter()
            .chain(payload)
            .collect(),
    };
    whole.write_to(head_file)?;

    swap_to(w.dir, head.generation, &head.data_file)?;
    Ok(head.generation)
}

struct Body<'w> {
    at: u64,
    parts: Vec<&'w [u8]>,
}

impl<'w> Body<'w> {
    fn append(&mut self, bytes: &'w [u8]) -> Extent {
        let extent = Extent {
            offset: self.at,
            len: bytes.len() as u64,
            checksum: xxh3_64(bytes),
        };
        self.at += extent.len;
        self.parts.push(bytes);
        extent
    }

    fn write_to(&self, file: File) -> std::io::Result<()> {
        let mut out = std::io::BufWriter::with_capacity(1 << 20, file);
        for part in &self.parts {
            out.write_all(part)?;
        }
        out.flush()
    }
}

fn append_blocks<'w>(body: &mut Body<'w>, fresh: &'w [Fresh], blocks: &mut Vec<BlockEntry>) {
    for &(month, commits, changes, ref bytes) in fresh {
        let extent = body.append(bytes);
        blocks.retain(|b| b.month != month);
        blocks.push(BlockEntry {
            month,
            commits,
            changes,
            extent,
        });
    }
    blocks.sort_by_key(|b| b.month);
}

/// The generations a cache passed through, oldest first, the current one last: each one written was made from the one before it, so its ids extend that one's.
pub fn generations(dir: &Path) -> Vec<u64> {
    std::fs::read_to_string(dir.join(GENERATIONS_FILE))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| u64::from_str_radix(l.trim(), 16).ok())
        .collect()
}

fn keep_generation(dir: &Path, previous: Option<u64>, generation: u64) -> std::io::Result<()> {
    let mut kept = generations(dir);
    if kept.last().copied() != previous {
        kept = previous.into_iter().collect();
    }
    kept.push(generation);
    let from = kept.len().saturating_sub(GENERATIONS_KEPT);
    let text: String = kept
        .get(from..)
        .unwrap_or(&[])
        .iter()
        .map(|g| format!("{g:016x}\n"))
        .collect();
    let tmp = dir.join(format!("{GENERATIONS_FILE}.{generation:016x}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, dir.join(GENERATIONS_FILE))
}

fn swap_to(dir: &Path, generation: u64, data_file: &str) -> std::io::Result<()> {
    let previous = current_generation(dir).ok();
    let previous_data = previous.and_then(|g| data_file_of(dir, g).ok());
    keep_generation(dir, previous, generation)?;
    let tmp = dir.join(format!("{POINTER_FILE}.{generation:016x}.tmp"));
    std::fs::write(&tmp, format!("{generation:016x}\n"))?;
    std::fs::rename(&tmp, dir.join(POINTER_FILE))?;

    let keep_head = |name: &str| {
        [Some(generation), previous]
            .into_iter()
            .flatten()
            .any(|g| name == format!("{g:016x}.head"))
    };
    let keep_data = |name: &str| name == data_file || previous_data.as_deref() == Some(name);
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let keep_cols = |name: &str| {
                [Some(generation), previous]
                    .into_iter()
                    .flatten()
                    .any(|g| name == format!("{g:016x}.cols"))
            };
            let stale = (name.ends_with(".cols") && !keep_cols(&name))
                || name.ends_with(".cols.writing")
                || (name.ends_with(".head") && !keep_head(&name))
                || (name.ends_with(".data") && !keep_data(&name))
                || name.ends_with(".tmp");
            if stale {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
}

fn data_file_of(dir: &Path, generation: u64) -> std::io::Result<String> {
    let mut file = File::open(head_path(dir, generation))?;
    file.seek(SeekFrom::Start(16))?;
    let mut len = [0u8; 8];
    file.read_exact(&mut len)?;
    let mut meta = Vec::new();
    file.take(u64::from_le_bytes(len)).read_to_end(&mut meta)?;
    let meta: Result<HeadMeta, Unusable> = decode(&meta);
    meta.map(|m| m.data_file)
        .map_err(|_| std::io::Error::other("the previous head is damaged"))
}

pub(super) fn new_generation() -> u64 {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let counter = GENERATION.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    xxh3_64(
        &[
            nanos.to_le_bytes(),
            (std::process::id() as u64).to_le_bytes(),
            counter.to_le_bytes(),
        ]
        .concat(),
    )
}

static GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub(super) fn head_of(
    index: &Index,
    lineage: u64,
    refs_fingerprint: u64,
    mailmap_fingerprint: u64,
    classify: ClassifyContext,
) -> HeadMeta {
    HeadMeta {
        schema_version: SCHEMA_VERSION,
        generation: 0,
        lineage,
        repo: index.repo.clone(),
        refs_fingerprint,
        mailmap_fingerprint,
        frontier: index.frontier.clone(),
        history_truncated: index.history_truncated,
        span: index.span,
        head_commit: index.head_commit,
        classify,
        data_file: String::new(),
        blocks: Vec::new(),
        id_runs: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subjects_written_in_one_go_have_the_form_they_had_byte_by_byte() {
        #[derive(Serialize)]
        struct ByteByByte {
            commits: Vec<CommitMeta>,
            changes: Vec<FileChange>,
            subjects: Vec<u8>,
        }
        for len in [0, 3, 250, 251, 70_000] {
            let subjects: Vec<u8> = (0..len).map(|n| (n % 251) as u8).collect();
            let block = Block {
                commits: Vec::new(),
                changes: Vec::new(),
                subjects: subjects.clone(),
            };
            let before = ByteByByte {
                commits: Vec::new(),
                changes: Vec::new(),
                subjects: subjects.clone(),
            };
            let bytes = encoded(&block).unwrap_or_default();
            assert_eq!(bytes, encoded(&before).unwrap_or_default());
            let back = decode::<Block>(&bytes).map(|b| b.subjects);
            assert_eq!(back, Ok(subjects));
        }
    }
}
