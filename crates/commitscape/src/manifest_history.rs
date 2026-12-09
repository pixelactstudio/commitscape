use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use commitscape_forge::manifests;
use commitscape_index::GixRepo;
use commitscape_report::sections::deps::{is_bot, ManifestChange, Named};

use crate::gather::SKIPPED_PARTS;

const PATHSPECS: [&str; 18] = [
    ":(glob)**/package.json",
    ":(glob)**/Cargo.toml",
    ":(glob)**/go.mod",
    ":(glob)**/pyproject.toml",
    ":(glob)**/requirements*.txt",
    ":(glob)**/requirements/*.txt",
    ":(glob)**/Gemfile",
    ":(glob)**/composer.json",
    ":(glob)**/pom.xml",
    ":(glob)**/*.csproj",
    ":(glob)**/*.fsproj",
    ":(glob)**/*.vbproj",
    ":(glob)**/Directory.Packages.props",
    ":(glob)**/Directory.Build.props",
    ":(glob).github/workflows/*.yml",
    ":(glob).github/workflows/*.yaml",
    ":(glob)**/action.yml",
    ":(glob)**/action.yaml",
];

const FETCHED_AT_ONCE: usize = 20_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Commit {
    pub at: i64,
    pub name: String,
    pub email: String,
    pub files: Vec<(String, Option<String>, Option<String>)>,
}

fn git(dir: &Path, args: &[&str], input: Option<Vec<u8>>, no_fetch: bool) -> Option<Vec<u8>> {
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(dir)
        .args(["-c", "core.quotepath=off"])
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if no_fetch {
        command.env("GIT_NO_LAZY_FETCH", "1");
    }
    let mut child = command.spawn().ok()?;
    let writer = input.and_then(|bytes| {
        let mut stdin = child.stdin.take()?;
        Some(std::thread::spawn(move || stdin.write_all(&bytes)))
    });
    let out = child.wait_with_output().ok()?;
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    out.status.success().then_some(out.stdout)
}

fn blob_of(oid: &str) -> Option<String> {
    (!oid.bytes().all(|b| b == b'0')).then(|| oid.to_string())
}

/// The commits of `git log --raw` that change a manifest, newest first, each with when it was made, who made it and each manifest's blob before and after.
pub fn read_log(text: &str) -> Vec<Commit> {
    let mut commits: Vec<Commit> = Vec::new();
    for line in text.lines() {
        if let Some(head) = line.strip_prefix('\u{1}') {
            let mut parts = head.split('\u{1f}');
            let (_, at, name, email) = (parts.next(), parts.next(), parts.next(), parts.next());
            commits.push(Commit {
                at: at.and_then(|t| t.trim().parse().ok()).unwrap_or(0),
                name: name.unwrap_or_default().to_string(),
                email: email.unwrap_or_default().to_string(),
                files: Vec::new(),
            });
            continue;
        }
        let Some(raw) = line.strip_prefix(':') else {
            continue;
        };
        let Some((meta, path)) = raw.split_once('\t') else {
            continue;
        };
        let fields: Vec<&str> = meta.split_whitespace().collect();
        let (Some(before), Some(after)) = (fields.get(2), fields.get(3)) else {
            continue;
        };
        let wanted = manifests::is_manifest(path)
            && !path.split('/').any(|part| SKIPPED_PARTS.contains(&part));
        if let (true, Some(commit)) = (wanted, commits.last_mut()) {
            commit
                .files
                .push((path.to_string(), blob_of(before), blob_of(after)));
        }
    }
    commits.retain(|c| !c.files.is_empty());
    commits
}

fn read_blobs(dir: &Path, oids: &[String]) -> HashMap<String, Vec<u8>> {
    let mut found = HashMap::new();
    let input = oids.join("\n").into_bytes();
    let Some(out) = git(dir, &["cat-file", "--batch"], Some(input), true) else {
        return found;
    };
    let mut rest = out.as_slice();
    while !rest.is_empty() {
        let Some(end) = rest.iter().position(|b| *b == b'\n') else {
            break;
        };
        let header = String::from_utf8_lossy(rest.get(..end).unwrap_or_default()).to_string();
        rest = rest.get(end + 1..).unwrap_or_default();
        let mut parts = header.split_whitespace();
        let (Some(oid), Some(kind), Some(size)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        let Ok(size) = size.parse::<usize>() else {
            continue;
        };
        let Some(body) = rest.get(..size) else {
            break;
        };
        if kind == "blob" {
            found.insert(oid.to_string(), body.to_vec());
        }
        rest = rest.get(size + 1..).unwrap_or_default();
    }
    found
}

fn missing(dir: &Path, oids: &[String]) -> Vec<String> {
    let input = oids.join("\n").into_bytes();
    let Some(out) = git(
        dir,
        &["cat-file", "--batch-check=%(objectname) %(objecttype)"],
        Some(input),
        true,
    ) else {
        return Vec::new();
    };
    String::from_utf8_lossy(&out)
        .lines()
        .filter_map(|l| l.strip_suffix(" missing"))
        .map(str::to_string)
        .collect()
}

fn fetch(dir: &Path, oids: &[String]) {
    for chunk in oids.chunks(FETCHED_AT_ONCE) {
        let input = format!("{}\n", chunk.join("\n")).into_bytes();
        let _ = git(
            dir,
            &[
                "-c",
                "fetch.negotiationAlgorithm=noop",
                "fetch",
                "--quiet",
                "--no-tags",
                "--no-write-fetch-head",
                "--recurse-submodules=no",
                "--filter=blob:none",
                "--stdin",
                "origin",
            ],
            Some(input),
            false,
        );
    }
}

fn declared(path: &str, bytes: Option<&Vec<u8>>, own: &BTreeSet<Named>) -> BTreeMap<Named, String> {
    let Some(bytes) = bytes else {
        return BTreeMap::new();
    };
    let mut out = BTreeMap::new();
    for d in manifests::parse(path, bytes) {
        let key = (d.ecosystem.word().to_string(), d.name);
        if own.contains(&key) {
            continue;
        }
        let entry: &mut String = out.entry(key).or_default();
        if entry.is_empty() {
            *entry = d.wanted;
        }
    }
    out
}

/// What each commit did to the direct dependencies, oldest first: the names that no manifest declared before it and one did after, those no manifest declares after it, and those whose wanted version it changed in a manifest.
pub fn changes_of(
    commits: &[Commit],
    blobs: &HashMap<String, Vec<u8>>,
    own: &BTreeSet<Named>,
) -> Vec<ManifestChange> {
    let mut holders: HashMap<Named, BTreeSet<String>> = HashMap::new();
    let mut out = Vec::new();
    for c in commits.iter().rev() {
        let mut touched: BTreeSet<Named> = BTreeSet::new();
        let mut held_before: BTreeSet<Named> = BTreeSet::new();
        let mut bumped: BTreeSet<Named> = BTreeSet::new();
        let mut read_files = Vec::new();
        for (path, before, after) in &c.files {
            let read = |oid: &Option<String>| oid.as_ref().and_then(|o| blobs.get(o));
            if (before.is_some() && read(before).is_none())
                || (after.is_some() && read(after).is_none())
            {
                continue;
            }
            read_files.push((
                path,
                declared(path, read(before), own),
                declared(path, read(after), own),
            ));
        }
        let paths: BTreeSet<&String> =
            read_files.iter().map(|(path, _, _)| *path).collect();
        for (_, was, now) in &read_files {
            for (name, wanted) in now {
                if let Some(old) = was.get(name) {
                    if !old.is_empty() && !wanted.is_empty() && old != wanted {
                        bumped.insert(name.clone());
                    }
                }
            }
            for name in was.keys().chain(now.keys()) {
                let elsewhere = holders
                    .get(name)
                    .is_some_and(|h| h.iter().any(|p| !paths.contains(p)));
                if was.contains_key(name) || elsewhere {
                    held_before.insert(name.clone());
                }
                touched.insert(name.clone());
            }
        }
        for (path, was, now) in &read_files {
            for name in was.keys().chain(now.keys()) {
                let held = holders.entry(name.clone()).or_default();
                if now.contains_key(name) {
                    held.insert((*path).clone());
                } else {
                    held.remove(*path);
                }
            }
        }
        let holds = |name: &Named| holders.get(name).is_some_and(|h| !h.is_empty());
        let before = |name: &Named| held_before.contains(name);
        let added: Vec<Named> = touched
            .iter()
            .filter(|n| !before(n) && holds(n))
            .cloned()
            .collect();
        let removed: Vec<Named> = touched
            .iter()
            .filter(|n| before(n) && !holds(n))
            .cloned()
            .collect();
        if added.is_empty() && removed.is_empty() && bumped.is_empty() {
            continue;
        }
        out.push(ManifestChange {
            at: c.at,
            bot: is_bot(&c.email) || is_bot(&c.name),
            author: c.name.clone(),
            added,
            removed,
            bumped: bumped.into_iter().collect(),
        });
    }
    out
}

/// The manifests' history from every commit HEAD reaches, Merge Commits aside, read with git; why not, when the clone is shallow or lacks old file contents it may not fetch.
pub fn changes(
    repo: &GixRepo,
    own: &BTreeSet<Named>,
    offline: bool,
) -> Result<Vec<ManifestChange>, String> {
    let dir = repo.path();
    let shallow = git(dir, &["rev-parse", "--is-shallow-repository"], None, true)
        .map(|o| String::from_utf8_lossy(&o).trim() == "true");
    match shallow {
        None => return Err("git could not read the repository's history".into()),
        Some(true) => {
            return Err(
                "the clone holds only its newest commits, so the manifests' history was not read"
                    .into(),
            )
        }
        Some(false) => {}
    }
    let partial = repo.is_partial();
    if partial && offline {
        return Err(
            "the clone lacks old file contents and --offline was given, so the manifests' history was not read"
                .into(),
        );
    }
    let mut args = vec![
        "log",
        "--no-merges",
        "--no-renames",
        "--raw",
        "--no-abbrev",
        "--format=%x01%H%x1f%ct%x1f%an%x1f%ae",
        "HEAD",
        "--",
    ];
    args.extend(PATHSPECS);
    let log = git(dir, &args, None, true)
        .ok_or_else(|| "git could not read the manifests' history".to_string())?;
    let commits = read_log(&String::from_utf8_lossy(&log));
    let oids: Vec<String> = commits
        .iter()
        .flat_map(|c| c.files.iter())
        .flat_map(|(_, before, after)| [before.clone(), after.clone()])
        .flatten()
        .collect::<BTreeSet<String>>()
        .into_iter()
        .collect();
    if partial {
        let lacking = missing(dir, &oids);
        if !lacking.is_empty() {
            fetch(dir, &lacking);
        }
    }
    let blobs = read_blobs(dir, &oids);
    Ok(changes_of(&commits, &blobs, own))
}

#[cfg(test)]
#[path = "../tests/unit/manifest_history.rs"]
mod tests;
