use std::fs::File;
use std::path::Path;

use commitscape_map::Stamp;
use commitscape_report::export;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::kept::FOLDER;

const LAST: &str = "last";

const TOLD: &str = "last.json";

pub(crate) const PACK: &str = "pack.bin";

pub(crate) const META: &str = "meta.json";

pub(crate) const SECTIONS: &str = "sections.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Place {
    name: String,
    len: u64,
    modified: u64,
    file: u64,
}

impl Place {
    fn of(dir: &Path, name: &str) -> Option<Place> {
        let stamp = Stamp::of(&File::open(dir.join(name)).ok()?).ok()?;
        Some(Place {
            name: name.to_string(),
            len: stamp.len,
            modified: u64::try_from(stamp.modified).ok()?,
            file: stamp.file,
        })
    }
}

/// What the last Build wrote, kept beside the cache as other names for the same files, so that a Build with nothing new gives them again.
#[derive(Debug, Serialize, Deserialize)]
pub(crate) struct Last {
    id: u64,
    asked: u64,
    boot: String,
    files: Vec<Place>,
    pub(crate) anchor: i64,
    pub(crate) people: usize,
    pub(crate) manifest: Value,
}

fn boot() -> Option<String> {
    std::fs::read_to_string("/proc/sys/kernel/random/boot_id").ok()
}

fn kept() -> impl Iterator<Item = &'static str> {
    export::FILES.into_iter().chain([META, PACK])
}

/// Gives a file another name, or copies it where the two names cannot be one file's.
fn linked(from: &Path, to: &Path) -> std::io::Result<()> {
    let _ = std::fs::remove_file(to);
    std::fs::hard_link(from, to).or_else(|_| std::fs::copy(from, to).map(|_| ()))
}

/// Takes away what an earlier Build wrote into `out`, whose files the cache may hold under other names and must not be written into.
pub(crate) fn clear(out: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(out)?;
    for name in kept().chain([export::MANIFEST, SECTIONS]) {
        match std::fs::remove_file(out.join(name)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Keeps the pack a Build wrote into `out`, for the next one to take its unchanged chunks from.
pub(crate) fn keep_pack(dir: &Path, out: &Path) -> std::io::Result<()> {
    let last = dir.join(FOLDER).join(LAST);
    std::fs::create_dir_all(&last)?;
    linked(&out.join(PACK), &last.join(PACK))
}

/// The pack the last Build wrote, whatever has changed since.
pub(crate) fn last_pack(dir: &Path) -> std::path::PathBuf {
    dir.join(FOLDER).join(LAST).join(PACK)
}

/// Forgets what the last Build wrote but its pack, which stays for the next one.
pub(crate) fn forget(dir: &Path) {
    let kept_in = dir.join(FOLDER);
    let _ = std::fs::remove_file(kept_in.join(TOLD));
    for name in kept().filter(|&name| name != PACK) {
        let _ = std::fs::remove_file(kept_in.join(LAST).join(name));
    }
}

impl Last {
    /// Keeps every file a Build wrote into `out`, told by the state it was made from (`id`) and what it was asked for. Only where the system tells one start from the next, since the files may not be on the disk yet: after a restart they are not used.
    pub(crate) fn keep(
        dir: &Path,
        out: &Path,
        (id, asked): (u64, u64),
        anchor: i64,
        people: usize,
        manifest: Value,
    ) -> Option<()> {
        let boot = boot()?;
        let kept_in = dir.join(FOLDER);
        let last = kept_in.join(LAST);
        for name in kept().filter(|&name| name != PACK) {
            std::fs::hard_link(out.join(name), last.join(name)).ok()?;
        }
        let told = Last {
            id,
            asked,
            boot,
            files: kept()
                .map(|name| Place::of(&last, name))
                .collect::<Option<_>>()?,
            anchor,
            people,
            manifest,
        };
        let part = kept_in.join("last.json.part");
        std::fs::write(&part, serde_json::to_vec(&told).ok()?).ok()?;
        std::fs::rename(part, kept_in.join(TOLD)).ok()
    }

    /// What the last Build wrote, when it was made from the same state and asked for the same, and nothing wrote to its files since.
    pub(crate) fn read(dir: &Path, id: u64, asked: u64) -> Option<Last> {
        let kept_in = dir.join(FOLDER);
        let told: Last = serde_json::from_slice(&std::fs::read(kept_in.join(TOLD)).ok()?).ok()?;
        let last = kept_in.join(LAST);
        let same = told.id == id
            && told.asked == asked
            && Some(&told.boot) == boot().as_ref()
            && told.files.len() == kept().count()
            && told
                .files
                .iter()
                .zip(kept())
                .all(|(was, name)| Place::of(&last, name).as_ref() == Some(was));
        same.then_some(told)
    }

    /// Gives the export's files again in `out`.
    pub(crate) fn give(&self, dir: &Path, out: &Path) -> std::io::Result<()> {
        let last = dir.join(FOLDER).join(LAST);
        for name in export::FILES {
            linked(&last.join(name), &out.join(name))?;
        }
        Ok(())
    }

    /// The people of the last Build's meta, as JSON.
    pub(crate) fn meta(&self, dir: &Path) -> std::io::Result<Vec<u8>> {
        std::fs::read(dir.join(FOLDER).join(LAST).join(META))
    }
}
