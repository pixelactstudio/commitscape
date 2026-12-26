use std::fs::{File, OpenOptions};
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};

use commitscape_core::Column;
use commitscape_map::Records;
use xxhash_rust::xxh3::xxh3_64;

const HEAD: usize = 4 + 8;

/// A file in the cache that is only ever added to: blocks, each behind its length and checksum. What a run cut short left half written is not read, and the next block written takes its place.
#[derive(Debug, Clone)]
pub(crate) struct Log {
    path: PathBuf,
    magic: &'static [u8; 8],
}

/// The whole blocks of a log, read in place.
#[derive(Debug, Default)]
pub(crate) struct Blocks {
    bytes: Column<u8>,
    at: Vec<Range<usize>>,
}

impl Blocks {
    pub fn iter(&self) -> impl Iterator<Item = &[u8]> {
        self.at.iter().filter_map(|r| self.bytes.get(r.clone()))
    }

    pub fn get(&self, block: usize) -> &[u8] {
        self.at
            .get(block)
            .and_then(|r| self.bytes.get(r.clone()))
            .unwrap_or_default()
    }

    /// Where the last whole block ends, for what is appended next.
    pub fn end(&self) -> u64 {
        self.at.last().map_or(0, |r| r.end as u64)
    }
}

fn put(out: &mut impl Write, block: &[u8]) -> io::Result<u64> {
    let len = u32::try_from(block.len()).map_err(io::Error::other)?;
    out.write_all(&len.to_le_bytes())?;
    out.write_all(&xxh3_64(block).to_le_bytes())?;
    out.write_all(block)?;
    Ok((HEAD + block.len()) as u64)
}

fn block_at(bytes: &[u8], at: usize) -> Option<Range<usize>> {
    let (head, rest) = bytes.get(at..)?.split_first_chunk::<HEAD>()?;
    let (len, sum) = head.split_first_chunk::<4>()?;
    let block = rest.get(..u32::from_le_bytes(*len) as usize)?;
    let start = at + HEAD;
    (xxh3_64(block).to_le_bytes() == sum).then_some(start..start + block.len())
}

impl Log {
    pub fn at(path: PathBuf, magic: &'static [u8; 8]) -> Log {
        Log { path, magic }
    }

    pub fn read(&self) -> Blocks {
        let bytes = File::open(&self.path).and_then(|file| {
            let size = usize::try_from(file.metadata()?.len()).map_err(io::Error::other)?;
            Records::<u8>::open(&file, 0, size)
        });
        let Ok(bytes) = bytes else {
            return Blocks::default();
        };
        let bytes = Column::mapped(Box::new(bytes));
        let mut at = Vec::new();
        if bytes.starts_with(self.magic) {
            let mut next = self.magic.len();
            while let Some(block) = block_at(&bytes, next) {
                next = block.end;
                at.push(block);
            }
        }
        Blocks { bytes, at }
    }

    /// Adds blocks where the whole ones end, or starts the log over when that is 0, and says where they end now.
    pub fn append<'b>(
        &self,
        end: u64,
        blocks: impl IntoIterator<Item = &'b [u8]>,
    ) -> io::Result<u64> {
        if end == 0 {
            let mut fresh = self.fresh()?;
            for block in blocks {
                fresh.push(block)?;
            }
            return fresh.keep();
        }
        let mut file = OpenOptions::new().write(true).open(&self.path)?;
        if file.metadata()?.len() != end {
            file.set_len(end)?;
        }
        file.seek(SeekFrom::Start(end))?;
        let mut out = BufWriter::with_capacity(1 << 20, file);
        let mut end = end;
        for block in blocks {
            end += put(&mut out, block)?;
        }
        out.flush()?;
        Ok(end)
    }

    /// A log written from its start, which takes this one's place once it is kept.
    pub fn fresh(&self) -> io::Result<Fresh> {
        let folder = self.path.parent().unwrap_or(Path::new("."));
        std::fs::create_dir_all(folder)?;
        let name = self.path.file_name().unwrap_or_default().to_string_lossy();
        let from = folder.join(format!("building.{name}"));
        let mut out = BufWriter::with_capacity(1 << 20, File::create(&from)?);
        out.write_all(self.magic)?;
        Ok(Fresh {
            out,
            end: self.magic.len() as u64,
            from,
            to: self.path.clone(),
        })
    }
}

pub(crate) struct Fresh {
    out: BufWriter<File>,
    end: u64,
    from: PathBuf,
    to: PathBuf,
}

impl Fresh {
    pub fn push(&mut self, block: &[u8]) -> io::Result<()> {
        self.end += put(&mut self.out, block)?;
        Ok(())
    }

    pub fn keep(self) -> io::Result<u64> {
        drop(
            self.out
                .into_inner()
                .map_err(io::IntoInnerError::into_error)?,
        );
        std::fs::rename(self.from, self.to)?;
        Ok(self.end)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    fn read(log: &Log) -> Vec<Vec<u8>> {
        log.read().iter().map(<[u8]>::to_vec).collect()
    }

    #[test]
    fn blocks_come_back_in_order_and_a_half_written_one_is_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("log");
        let log = Log::at(path.clone(), b"TESTLOG\x01");
        assert!(read(&log).is_empty());
        let end = log.append(0, [&b"one"[..], b""]).unwrap();
        assert_eq!(end, log.read().end());
        let end = log.append(end, [&b"three"[..]]).unwrap();
        assert_eq!(end, log.read().end());
        let all = [b"one".to_vec(), Vec::new(), b"three".to_vec()];
        assert_eq!(read(&log), all);

        let whole = std::fs::read(&path).unwrap();
        for cut in 0..whole.len() {
            std::fs::write(&path, &whole[..cut]).unwrap();
            let held = read(&log);
            assert!(all.starts_with(&held) && held.len() < 3, "{cut}");
            log.append(log.read().end(), [&b"next"[..]]).unwrap();
            let mut expected = held;
            expected.push(b"next".to_vec());
            assert_eq!(read(&log), expected);
        }
        let mut broken = whole.clone();
        broken[whole.len() - 1] ^= 1;
        std::fs::write(&path, &broken).unwrap();
        assert_eq!(read(&log), all[..2]);
        let other = Log::at(path, b"TESTLOG\x02");
        assert!(read(&other).is_empty());
        other.append(other.read().end(), [&b"new"[..]]).unwrap();
        assert_eq!(read(&other), [b"new".to_vec()]);
        assert!(!dir.path().join("building.log").exists());
    }

    #[test]
    fn a_log_written_afresh_replaces_the_old_one_only_when_kept() {
        let dir = tempfile::tempdir().unwrap();
        let log = Log::at(dir.path().join("log"), b"TESTLOG\x01");
        log.append(0, [&b"old"[..]]).unwrap();
        let mut fresh = log.fresh().unwrap();
        fresh.push(b"new").unwrap();
        assert_eq!(read(&log), [b"old".to_vec()]);
        fresh.keep().unwrap();
        assert_eq!(read(&log), [b"new".to_vec()]);
    }
}
