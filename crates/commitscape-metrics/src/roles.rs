use std::sync::LazyLock;

use commitscape_core::{FileClass, FileId, Index, Names};

pub use commitscape_core::{role_of, Role};

static LOCKFILES: LazyLock<Names> = LazyLock::new(|| {
    Names::of([
        "npm-shrinkwrap.json",
        "go.sum",
        "go.work.sum",
        "package.resolved",
    ])
});

static GENERATED_FOLDERS: LazyLock<Names> = LazyLock::new(|| {
    Names::of([
        "node_modules",
        "vendor",
        "third_party",
        "dist",
        ".next",
        "__snapshots__",
    ])
});

static GENERATED_MARKS: LazyLock<Names> =
    LazyLock::new(|| Names::of(["min", "generated", "gen"]));

fn ends(a: &[u8], b: &str) -> bool {
    a.len()
        .checked_sub(b.len())
        .and_then(|at| a.get(at..))
        .is_some_and(|tail| tail.eq_ignore_ascii_case(b.as_bytes()))
}

fn split(path: &[u8]) -> (Option<&[u8]>, &[u8]) {
    match path.iter().rposition(|&b| b == b'/') {
        Some(i) => (path.get(..i), path.get(i + 1..).unwrap_or_default()),
        None => (None, path),
    }
}

fn between_dots(name: &[u8]) -> impl Iterator<Item = &[u8]> {
    let last = name.iter().rposition(|&b| b == b'.').unwrap_or(0);
    let before = name.get(..last).unwrap_or_default();
    before.split(|&b| b == b'.').skip(1)
}

/// Whether a file's own name says it is a lockfile.
pub(crate) fn is_lockfile_name(name: &[u8]) -> bool {
    const ENDS: [&str; 5] = [".lock", ".lockb", "-lock.json", "-lock.yaml", ".lockfile"];
    ENDS.iter().any(|e| ends(name, e)) || LOCKFILES.has(name)
}

pub fn is_lockfile(path: &[u8]) -> bool {
    is_lockfile_name(split(path).1)
}

/// Whether everything in a folder of this name looks generated.
pub(crate) fn is_generated_folder(name: &[u8]) -> bool {
    GENERATED_FOLDERS.has(name)
}

/// Whether a file's own name looks like that of a Generated File.
pub(crate) fn is_generated_name(name: &[u8]) -> bool {
    ends(name, ".map")
        || ends(name, ".snap")
        || ends(name, ".pb.go")
        || between_dots(name).any(|part| GENERATED_MARKS.has(part))
}

pub fn looks_generated(path: &[u8]) -> bool {
    let (dirs, name) = split(path);
    let mut dirs = dirs.into_iter().flat_map(|d| d.split(|&b| b == b'/'));
    dirs.any(is_generated_folder) || is_generated_name(name)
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

#[cfg(test)]
mod tests {
    use super::*;

    fn lockfile_as_text(path: &[u8]) -> bool {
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

    fn generated_as_text(path: &[u8]) -> bool {
        let path = String::from_utf8_lossy(path).to_ascii_lowercase();
        let name = path.rsplit('/').next().unwrap_or(&path);
        let mut dirs = path.split('/').take(path.matches('/').count());
        dirs.any(|d| {
            matches!(
                d,
                "node_modules" | "vendor" | "third_party" | "dist" | ".next" | "__snapshots__"
            )
        }) || name.contains(".min.")
            || name.ends_with(".map")
            || name.contains(".generated.")
            || name.contains(".gen.")
            || name.ends_with(".snap")
            || name.ends_with(".pb.go")
    }

    #[test]
    fn paths_are_read_as_their_lower_case_text_is() {
        const PIECES: [&[u8]; 20] = [
            b"a",
            b"/",
            b"Vendor",
            b"dist/",
            b"/node_modules/",
            b".min.",
            b".MAP",
            b".gen.",
            b".generated.",
            b".snap",
            b".pb.go",
            b".lock",
            b"-Lock.json",
            b"-lock.yaml",
            b"go.sum",
            b"Package.resolved",
            b"npm-shrinkwrap.json",
            b"\xff",
            b"\xc3\xa9",
            b"",
        ];
        for n in 0..PIECES.len().pow(3) {
            let mut at = n;
            let mut path = Vec::new();
            for _ in 0..3 {
                path.extend_from_slice(PIECES.get(at % PIECES.len()).copied().unwrap_or_default());
                at /= PIECES.len();
            }
            let shown = String::from_utf8_lossy(&path);
            assert_eq!(is_lockfile(&path), lockfile_as_text(&path), "{shown}");
            assert_eq!(looks_generated(&path), generated_as_text(&path), "{shown}");
        }
    }
}
