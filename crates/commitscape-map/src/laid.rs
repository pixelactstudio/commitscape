use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use commitscape_core::{Column, Record};

use crate::{invalid, read_exact_at, write_all_at, Records};

/// Where a section may start: a multiple of the page size, so it can be mapped.
pub const PAGE: u64 = 4096;

const FIXED: usize = 40;

const PIECE: usize = 1 << 20;

static PART: AtomicU64 = AtomicU64::new(0);

/// What tells whether a file is still the one it was: its length, when it was last written to and, on Unix, which file it is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Stamp {
    pub len: u64,
    pub modified: u128,
    pub file: u64,
}

impl Stamp {
    /// The stamp a file has now.
    pub fn of(file: &File) -> io::Result<Stamp> {
        let meta = file.metadata()?;
        #[cfg(unix)]
        let id = std::os::unix::fs::MetadataExt::ino(&meta);
        #[cfg(not(unix))]
        let id = 0;
        Ok(Stamp {
            len: meta.len(),
            modified: since_epoch(meta.modified()?).as_nanos(),
            file: id,
        })
    }
}

fn since_epoch(at: SystemTime) -> Duration {
    at.duration_since(UNIX_EPOCH).unwrap_or_default()
}

fn aligned(at: u64) -> u64 {
    at.div_ceil(PAGE) * PAGE
}

/// A file of sections being laid out, each from a page boundary: its sections are given their places first, may then be written in any order and from several threads, and the file appears under its name whole, or not at all.
pub struct Laying {
    file: File,
    part: PathBuf,
    to: PathBuf,
    magic: [u8; 8],
    id: u64,
    placed: Vec<(u64, u64)>,
    end: u64,
    done: bool,
}

impl Laying {
    /// Starts a file that will be named `to`, told from other kinds of file by `magic` and from other files of its kind by `id`, with sections of these lengths in bytes.
    pub fn start(to: &Path, magic: [u8; 8], id: u64, lengths: &[u64]) -> io::Result<Laying> {
        let mut name = to.file_name().unwrap_or_default().to_os_string();
        name.push(format!(
            ".{}.{}.part",
            std::process::id(),
            PART.fetch_add(1, Ordering::Relaxed)
        ));
        let part = to.with_file_name(name);
        let mut open = std::fs::OpenOptions::new();
        open.read(true).write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
        let file = open.open(&part)?;
        let mut at = aligned((FIXED + 16 * lengths.len()) as u64);
        let mut placed = Vec::with_capacity(lengths.len());
        for &len in lengths {
            placed.push((at, len));
            at = aligned(at + len);
        }
        Ok(Laying {
            file,
            part,
            to: to.to_path_buf(),
            magic,
            id,
            placed,
            end: at,
            done: false,
        })
    }

    /// Writes bytes into a section, from `at` bytes into it.
    pub fn write_at(&self, section: usize, at: u64, bytes: &[u8]) -> io::Result<()> {
        let &(from, len) = self
            .placed
            .get(section)
            .ok_or_else(|| invalid("no such section"))?;
        if at + bytes.len() as u64 > len {
            return Err(invalid("more bytes than the section was given room for"));
        }
        write_all_at(&self.file, bytes, from + at)
    }

    /// Writes a section's records, exactly as they lie in memory.
    pub fn write<T: Record>(&self, section: usize, items: &[T]) -> io::Result<()> {
        let mut buf = vec![0u8; (items.len() * T::SIZE).min(PIECE.div_ceil(T::SIZE) * T::SIZE)];
        let mut at = 0u64;
        for piece in items.chunks(PIECE.div_ceil(T::SIZE)) {
            for (item, slot) in piece.iter().zip(buf.chunks_exact_mut(T::SIZE)) {
                item.write_to(slot);
            }
            let bytes = buf.get(..piece.len() * T::SIZE).unwrap_or(&[]);
            self.write_at(section, at, bytes)?;
            at += bytes.len() as u64;
        }
        Ok(())
    }

    /// Waits until everything written so far is on the disk, so that a file cut off by a crash has no header and is refused.
    pub fn sync(&self) -> io::Result<()> {
        self.file.sync_data()
    }

    fn header(&self, sealed: u64) -> Vec<u8> {
        let mut out = Vec::with_capacity(FIXED + 16 * self.placed.len());
        out.extend_from_slice(&self.magic);
        out.extend_from_slice(&self.id.to_le_bytes());
        out.extend_from_slice(&self.end.to_le_bytes());
        out.extend_from_slice(&sealed.to_le_bytes());
        out.extend_from_slice(&(self.placed.len() as u64).to_le_bytes());
        for (at, len) in &self.placed {
            out.extend_from_slice(&at.to_le_bytes());
            out.extend_from_slice(&len.to_le_bytes());
        }
        out
    }

    /// Seals the file and gives it its name, replacing the one before. Sealing writes down when the file was last written to and sets that as its time, so a file anything wrote to afterwards is known. Nothing waits for the disk: `Laid::sync` does. Returns the file's length.
    pub fn finish(mut self) -> io::Result<u64> {
        let sealed = since_epoch(SystemTime::now()).as_secs();
        self.file.set_len(self.end)?;
        write_all_at(&self.file, &self.header(sealed), 0)?;
        self.file
            .set_modified(UNIX_EPOCH + Duration::from_secs(sealed))?;
        std::fs::rename(&self.part, &self.to)?;
        self.done = true;
        Ok(self.end)
    }
}

impl Drop for Laying {
    fn drop(&mut self) {
        if !self.done {
            let _ = std::fs::remove_file(&self.part);
        }
    }
}

/// A file `Laying` wrote, its sections read in place.
pub struct Laid {
    file: File,
    placed: Vec<(u64, u64)>,
    checked: Option<Stamp>,
    pub id: u64,
}

impl Laid {
    /// Opens a file of sections of the kind `magic` names. A file cut short, or with sections outside it, is refused.
    pub fn open(path: &Path, magic: [u8; 8]) -> io::Result<Laid> {
        let file = File::open(path)?;
        let stamp = Stamp::of(&file)?;
        let mut head = vec![0u8; PAGE.min(stamp.len) as usize];
        read_exact_at(&file, &mut head, 0)?;
        if head.get(..8) != Some(magic.as_slice()) {
            return Err(invalid("another kind of file"));
        }
        let number = |bytes: &[u8], at: usize| -> io::Result<u64> {
            bytes
                .get(at..at + 8)
                .and_then(|b| b.try_into().ok())
                .map(u64::from_le_bytes)
                .ok_or_else(|| invalid("the file is cut short"))
        };
        let (id, end, sealed, count) = (
            number(&head, 8)?,
            number(&head, 16)?,
            number(&head, 24)?,
            number(&head, 32)?,
        );
        if end != stamp.len {
            return Err(invalid("the file is cut short"));
        }
        let table = usize::try_from(count)
            .ok()
            .and_then(|n| n.checked_mul(16))
            .and_then(|n| n.checked_add(FIXED))
            .filter(|&n| n as u64 <= end)
            .ok_or_else(|| invalid("the file has no table of sections"))?;
        if table > head.len() {
            head.resize(table, 0);
            read_exact_at(&file, &mut head, 0)?;
        }
        let mut placed = Vec::new();
        for i in 0..count as usize {
            let (at, len) = (
                number(&head, FIXED + 16 * i)?,
                number(&head, FIXED + 16 * i + 8)?,
            );
            if at % PAGE != 0 || at.checked_add(len).is_none_or(|to| to > end) {
                return Err(invalid("a section lies outside the file"));
            }
            placed.push((at, len));
        }
        let whole = stamp.modified == Duration::from_secs(sealed).as_nanos();
        Ok(Laid {
            file,
            placed,
            checked: whole.then_some(stamp),
            id,
        })
    }

    /// Whether nothing wrote to the file since it was sealed.
    pub fn sealed(&self) -> bool {
        self.checked.is_some()
    }

    /// How many bytes a section holds; none for a section the file does not have.
    pub fn len(&self, section: usize) -> u64 {
        self.placed.get(section).map_or(0, |&(_, len)| len)
    }

    /// A section's records, read in place. Those of a sealed file are not looked at first; those of any other are checked, every one.
    pub fn column<T: Record>(&self, section: usize) -> io::Result<Column<T>> {
        let &(at, len) = self
            .placed
            .get(section)
            .ok_or_else(|| invalid("no such section"))?;
        let bytes = usize::try_from(len).map_err(|_| invalid("too many records"))?;
        if !bytes.is_multiple_of(T::SIZE) {
            return Err(invalid("not whole records"));
        }
        if bytes == 0 {
            return Ok(Column::default());
        }
        let records = match &self.checked {
            Some(stamp) => Records::<T>::open_stamped(&self.file, at, bytes / T::SIZE, stamp),
            None => Records::<T>::open(&self.file, at, bytes / T::SIZE),
        }?;
        Ok(Column::mapped(Box::new(records)))
    }

    /// A section's bytes, copied into memory.
    pub fn bytes(&self, section: usize) -> io::Result<Vec<u8>> {
        let &(at, len) = self
            .placed
            .get(section)
            .ok_or_else(|| invalid("no such section"))?;
        let mut out = vec![0u8; usize::try_from(len).map_err(|_| invalid("too long"))?];
        read_exact_at(&self.file, &mut out, at)?;
        Ok(out)
    }

    /// Waits until the file is on the disk.
    pub fn sync(&self) -> io::Result<()> {
        self.file.sync_data()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::indexing_slicing)]

    use super::*;
    use commitscape_core::{ChangeKind, FileChange, FileId};

    const MAGIC: [u8; 8] = *b"TESTLAID";

    fn changes() -> Vec<FileChange> {
        (0..5000)
            .map(|i| FileChange::new(FileId(i), ChangeKind::Modified, None))
            .collect()
    }

    fn laid(path: &Path) {
        let numbers = [3u32, 1, 2];
        let changes = changes();
        let laying = Laying::start(
            path,
            MAGIC,
            7,
            &[12, 0, (changes.len() * FileChange::SIZE) as u64, 5],
        )
        .expect("started");
        laying.write(2, &changes).expect("records");
        laying.write(0, &numbers).expect("numbers");
        laying.write_at(3, 2, b"llo").expect("bytes");
        laying.write_at(3, 0, b"he").expect("bytes");
        assert!(laying.write_at(3, 4, b"xx").is_err());
        laying.finish().expect("named");
    }

    #[test]
    fn sections_read_back_in_place_and_nothing_is_left_beside_the_file() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a");
        laid(&path);
        laid(&path);
        let read = Laid::open(&path, MAGIC).expect("opened");
        assert!(read.sealed());
        assert_eq!(read.id, 7);
        assert_eq!(&*read.column::<u32>(0).expect("numbers"), &[3, 1, 2]);
        assert!(read.column::<u32>(1).expect("nothing").is_empty());
        assert_eq!(&*read.column::<FileChange>(2).expect("records"), &changes());
        assert_eq!(read.bytes(3).expect("bytes"), b"hello");
        assert!(read.column::<u32>(3).is_err());
        assert!(read.column::<u32>(4).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).expect("a folder").count(), 1);
    }

    #[test]
    fn a_file_written_to_since_is_not_sealed_and_its_records_are_checked() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a");
        laid(&path);
        let mut bytes = std::fs::read(&path).expect("read");
        let at = PAGE as usize * 2 + 4;
        assert_eq!(bytes[at], ChangeKind::Modified as u8);
        std::fs::write(&path, &bytes).expect("written again");
        let read = Laid::open(&path, MAGIC).expect("opened");
        assert!(!read.sealed());
        assert_eq!(&*read.column::<FileChange>(2).expect("records"), &changes());
        bytes[at] = 200;
        std::fs::write(&path, &bytes).expect("damaged");
        let read = Laid::open(&path, MAGIC).expect("opened");
        assert!(read.column::<FileChange>(2).is_err());
    }

    #[test]
    fn a_file_cut_short_or_of_another_kind_is_refused() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a");
        laid(&path);
        assert!(Laid::open(&path, *b"OTHERONE").is_err());
        let bytes = std::fs::read(&path).expect("read");
        for len in [0, 4, 30, 60, 4096, bytes.len() - 1] {
            std::fs::write(&path, &bytes[..len]).expect("cut");
            assert!(Laid::open(&path, MAGIC).is_err(), "{len} bytes");
        }
        let mut wild = bytes.clone();
        wild[FIXED..FIXED + 8].copy_from_slice(&(PAGE * 1000).to_le_bytes());
        std::fs::write(&path, &wild).expect("written");
        assert!(Laid::open(&path, MAGIC).is_err());
    }

    #[test]
    fn a_file_never_finished_leaves_nothing() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a");
        drop(Laying::start(&path, MAGIC, 1, &[4]).expect("started"));
        assert_eq!(std::fs::read_dir(dir.path()).expect("a folder").count(), 0);
    }
}
