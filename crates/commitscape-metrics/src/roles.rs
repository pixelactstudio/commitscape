use commitscape_core::{FileClass, FileId, Index};

pub use commitscape_core::{role_of, Role};

pub fn is_lockfile(path: &[u8]) -> bool {
    let path = String::from_utf8_lossy(path).to_ascii_lowercase();
    let name = path.rsplit('/').next().unwrap_or(&path);
    name.ends_with(".lock")
        || name.ends_with(".lockb")
        || name.ends_with("-lock.json")
        || name.ends_with("-lock.yaml")
        || name.ends_with(".lockfile")
        || matches!(
            name,
            "npm-shrinkwrap.json" | "go.sum" | "go.work.sum" | "package.resolved"
        )
}

pub fn looks_generated(path: &[u8]) -> bool {
    let path = String::from_utf8_lossy(path).to_ascii_lowercase();
    let name = path.rsplit('/').next().unwrap_or(&path);
    let dirs = path.split('/').take(path.matches('/').count());
    let in_dir = dirs.into_iter().any(|d| {
        matches!(
            d,
            "node_modules" | "vendor" | "third_party" | "dist" | ".next" | "__snapshots__"
        )
    });
    in_dir
        || name.contains(".min.")
        || name.ends_with(".map")
        || name.contains(".generated.")
        || name.contains(".gen.")
        || name.ends_with(".snap")
        || name.ends_with(".pb.go")
}

/// Which files' Lines Changed are left out, by FileId: lockfiles, and Generated Files by their class at HEAD or, for files gone from HEAD, by their path.
pub fn skipped_files(index: &Index) -> Vec<bool> {
    let mut generated = vec![None::<bool>; index.paths.len()];
    for h in &index.head {
        if let Some(slot) = generated.get_mut(h.file.idx()) {
            *slot = Some(matches!(
                h.class,
                FileClass::Generated | FileClass::Vendored
            ));
        }
    }
    (0..index.paths.len())
        .map(|i| {
            let path = index.paths.path(FileId(i as u32));
            let g = generated
                .get(i)
                .copied()
                .flatten()
                .unwrap_or_else(|| path.is_some_and(looks_generated));
            g || path.is_some_and(is_lockfile)
        })
        .collect()
}
