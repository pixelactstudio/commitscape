use std::cmp::Ordering;

const PRERELEASE_WORDS: [&str; 13] = [
    "alpha",
    "beta",
    "rc",
    "pre",
    "dev",
    "snapshot",
    "canary",
    "next",
    "nightly",
    "preview",
    "insiders",
    "experimental",
    "milestone",
];

/// Every run of digits in a version, as numbers: `1.2.3-rc.4` is [1, 2, 3, 4].
pub fn version_parts(version: &str) -> Vec<u64> {
    version
        .split(|c: char| !c.is_ascii_digit())
        .filter(|p| !p.is_empty())
        .filter_map(|p| p.parse().ok())
        .collect()
}

fn split_core(version: &str) -> (&str, &str) {
    let bare = version.trim().trim_start_matches(['v', 'V', '=']);
    let end = bare
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(bare.len());
    (
        bare.get(..end).unwrap_or_default(),
        bare.get(end..).unwrap_or_default(),
    )
}

/// The numbers of a version's release, before any pre-release or build part, without trailing zeros: `v4.8.0-rc.2` is [4, 8].
pub fn version_core(version: &str) -> Vec<u64> {
    let mut parts = version_parts(split_core(version).0);
    while parts.last() == Some(&0) {
        parts.pop();
    }
    parts
}

/// Whether a version names a pre-release: a word such as `alpha`, `beta`, `rc`, `canary` or `snapshot` in it, a PyPI `a1`/`b2`, or a Maven milestone `-M1`.
pub fn is_prerelease(version: &str) -> bool {
    let lower = version.to_ascii_lowercase();
    let pep440 = lower
        .as_bytes()
        .windows(3)
        .any(|w| matches!(w, [d, b'a' | b'b', n] if d.is_ascii_digit() && n.is_ascii_digit()));
    let milestone = lower.split(['-', '.']).any(|part| {
        part.len() > 1
            && part.starts_with('m')
            && part
                .get(1..)
                .is_some_and(|n| n.bytes().all(|b| b.is_ascii_digit()))
    });
    pep440
        || milestone
        || lower
            .split(|c: char| !c.is_ascii_alphabetic())
            .any(|word| PRERELEASE_WORDS.contains(&word))
}

/// Orders two versions by their release numbers, a stable release after its pre-releases, then by the numbers after the release.
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    version_core(a)
        .cmp(&version_core(b))
        .then_with(|| is_prerelease(b).cmp(&is_prerelease(a)))
        .then_with(|| version_parts(split_core(a).1).cmp(&version_parts(split_core(b).1)))
}
