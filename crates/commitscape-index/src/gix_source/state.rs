use std::io::ErrorKind;
use std::path::Path;

use xxhash_rust::xxh3::Xxh3;

use super::GixRepo;

const REFS: [&str; 4] = ["heads", "remotes", "tags", "replace"];

fn told(h: &mut Xxh3, name: &[u8], bytes: Option<&[u8]>) {
    h.update(&(name.len() as u64).to_le_bytes());
    h.update(name);
    match bytes {
        Some(bytes) => {
            h.update(&(bytes.len() as u64 + 1).to_le_bytes());
            h.update(bytes);
        }
        None => h.update(&0u64.to_le_bytes()),
    }
}

fn file(h: &mut Xxh3, name: &str, path: &Path) -> std::io::Result<()> {
    match std::fs::read(path) {
        Ok(bytes) => told(h, name.as_bytes(), Some(&bytes)),
        Err(e) if e.kind() == ErrorKind::NotFound => told(h, name.as_bytes(), None),
        Err(e) => return Err(e),
    }
    Ok(())
}

fn loose(h: &mut Xxh3, name: &str, dir: &Path) -> std::io::Result<()> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    let mut found = entries.collect::<std::io::Result<Vec<_>>>()?;
    found.sort_unstable_by_key(std::fs::DirEntry::file_name);
    for entry in found {
        let at = entry.file_name();
        let at = format!("{name}/{}", at.to_string_lossy());
        let path = entry.path();
        if std::fs::metadata(&path).is_ok_and(|m| m.is_dir()) {
            loose(h, &at, &path)?;
        } else if !at.ends_with(".lock") {
            file(h, &at, &path)?;
        }
    }
    Ok(())
}

impl GixRepo {
    /// One number for everything in the repository that what is worked out from it depends on: HEAD and the commit it names, every branch, remote branch, tag and replacement as git's own files hold them, where the history was cut short, and the work tree's `.mailmap` and `.git-blame-ignore-revs`. The files are read whole but not taken apart, so a hundred thousand packed refs cost a few milliseconds. None when it cannot be told, and nothing should be kept under it.
    pub fn state(&self) -> Option<u64> {
        let (own, shared) = (self.repo.git_dir(), self.repo.common_dir());
        if shared.join("reftable").exists() {
            return None;
        }
        let mut h = Xxh3::new();
        file(&mut h, "HEAD", &own.join("HEAD")).ok()?;
        let head = self.repo.head_id().ok();
        told(&mut h, b"head", head.as_ref().map(|id| id.as_bytes()));
        for name in ["packed-refs", "shallow"] {
            file(&mut h, name, &shared.join(name)).ok()?;
        }
        for kind in REFS {
            loose(&mut h, kind, &shared.join("refs").join(kind)).ok()?;
        }
        let tree = self.repo.workdir();
        told(&mut h, b"work tree", tree.map(|_| &[][..]));
        if let Some(tree) = tree {
            for name in [".mailmap", ".git-blame-ignore-revs"] {
                file(&mut h, name, &tree.join(name)).ok()?;
            }
        }
        Some(h.digest())
    }
}
