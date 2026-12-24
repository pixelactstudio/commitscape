use commitscape_core::{FileClass, FileId, Index};

pub use commitscape_core::{role_of, Role};

fn is(a: &[u8], b: &str) -> bool {
    a.eq_ignore_ascii_case(b.as_bytes())
}

fn ends(a: &[u8], b: &str) -> bool {
    a.len()
        .checked_sub(b.len())
        .and_then(|at| a.get(at..))
        .is_some_and(|tail| is(tail, b))
}

fn holds(a: &[u8], b: &str) -> bool {
    a.windows(b.len().max(1)).any(|w| is(w, b))
}

fn split(path: &[u8]) -> (Option<&[u8]>, &[u8]) {
    match path.iter().rposition(|&b| b == b'/') {
        Some(i) => (path.get(..i), path.get(i + 1..).unwrap_or_default()),
        None => (None, path),
    }
}

pub fn is_lockfile(path: &[u8]) -> bool {
    const ENDS: [&str; 5] = [".lock", ".lockb", "-lock.json", "-lock.yaml", ".lockfile"];
    const NAMES: [&str; 4] = [
        "npm-shrinkwrap.json",
        "go.sum",
        "go.work.sum",
        "package.resolved",
    ];
    let (_, name) = split(path);
    ENDS.iter().any(|e| ends(name, e)) || NAMES.iter().any(|n| is(name, n))
}

pub fn looks_generated(path: &[u8]) -> bool {
    const DIRS: [&str; 6] = [
        "node_modules",
        "vendor",
        "third_party",
        "dist",
        ".next",
        "__snapshots__",
    ];
    let (dirs, name) = split(path);
    dirs.is_some_and(|dirs| {
        dirs.split(|&b| b == b'/')
            .any(|d| DIRS.iter().any(|n| is(d, n)))
    }) || ends(name, ".map")
        || ends(name, ".snap")
        || ends(name, ".pb.go")
        || holds(name, ".min.")
        || holds(name, ".generated.")
        || holds(name, ".gen.")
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
