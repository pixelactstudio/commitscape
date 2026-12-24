use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Mutex;

use commitscape_core::Oid;
use commitscape_forge::manifests::{self, Declared};
use commitscape_index::graph::CommitGraph;
use commitscape_index::{load, repo_dir, CacheOptions, GixRepo, RepoSource};
use commitscape_report::sections::deps::{is_bot, ManifestChange, Named};

use crate::gather::SKIPPED_PARTS;

pub(crate) mod kept;
mod walk;

const KEPT: &str = "manifests";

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

/// Fetches blobs a partial clone lacks from its remote, many in one go.
pub fn fetch(dir: &Path, oids: &[String]) {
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

/// What each version of a manifest declares, read once: the names and the version each wants, by the file's format and blob.
#[derive(Debug, Clone, Default)]
pub struct Versions {
    names: Vec<Named>,
    name_places: HashMap<Named, u32>,
    wanted: Vec<String>,
    wanted_places: HashMap<String, u32>,
    read: HashMap<(&'static str, String), Vec<(u32, u32)>>,
}

impl Versions {
    fn wanted_place(&mut self, wanted: String) -> u32 {
        if wanted.is_empty() {
            return 0;
        }
        let list = &mut self.wanted;
        *self
            .wanted_places
            .entry(wanted)
            .or_insert_with_key(|wanted| {
                list.push(wanted.clone());
                list.len() as u32
            })
    }

    fn name_place(&mut self, name: Named) -> u32 {
        let list = &mut self.names;
        *self.name_places.entry(name).or_insert_with_key(|name| {
            list.push(name.clone());
            (list.len() - 1) as u32
        })
    }

    /// Keeps what one version of a manifest declares: each name once, with the first version wanted of it that is not empty.
    pub fn keep(&mut self, format: &'static str, blob: String, declared: Vec<Declared>) {
        let mut found: BTreeMap<u32, u32> = BTreeMap::new();
        for d in declared {
            let name = self.name_place((d.ecosystem.word().to_string(), d.name));
            let wanted = self.wanted_place(d.wanted);
            let entry = found.entry(name).or_default();
            if *entry == 0 {
                *entry = wanted;
            }
        }
        self.read
            .insert((format, blob), found.into_iter().collect());
    }

    fn get(&self, path: &str, blob: Option<&String>) -> Option<&[(u32, u32)]> {
        let Some(blob) = blob else {
            return Some(&[]);
        };
        let format = manifests::format_of(path)?;
        self.read.get(&(format, blob.clone())).map(Vec::as_slice)
    }
}

/// Every version of a manifest the commits hold before or after them, once per format and blob, with a path it was at, the versions of one path together.
fn versions_in(commits: &[Commit]) -> Vec<(&'static str, String, String)> {
    let mut at: Vec<(&str, usize, &String)> = commits
        .iter()
        .enumerate()
        .flat_map(|(i, c)| c.files.iter().map(move |f| (i, f)))
        .flat_map(|(i, (path, before, after))| {
            [before, after]
                .into_iter()
                .flatten()
                .map(move |blob| (path.as_str(), i, blob))
        })
        .collect();
    at.sort_unstable();
    let mut seen: HashSet<(&str, &str)> = HashSet::with_capacity(at.len());
    at.into_iter()
        .filter_map(|(path, _, blob)| {
            let format = manifests::format_of(path)?;
            seen.insert((format, blob.as_str()))
                .then(|| (format, blob.clone(), path.to_string()))
        })
        .collect()
}

fn read_versions(repo: &GixRepo, wanted: &[(&'static str, String, String)], into: &mut Versions) {
    let blobs: Vec<Oid> = wanted
        .iter()
        .map(|(_, blob, _)| Oid::from_hex(blob).unwrap_or(Oid([0; 20])))
        .collect();
    let found: Mutex<Vec<(usize, Vec<Declared>)>> = Mutex::new(Vec::with_capacity(blobs.len()));
    repo.blobs_held(&blobs, &|at, bytes| {
        let Some((_, _, path)) = wanted.get(at) else {
            return;
        };
        let declared = manifests::parse(path, bytes);
        found
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push((at, declared));
    });
    let mut found = found.into_inner().unwrap_or_else(|e| e.into_inner());
    found.sort_unstable_by_key(|(at, _)| *at);
    for (at, declared) in found {
        if let Some((format, blob, _)) = wanted.get(at) {
            into.keep(format, blob.clone(), declared);
        }
    }
}

/// What each commit did to the direct dependencies, oldest first: the names that no manifest declared before it and one did after, those no manifest declares after it, and those whose wanted version it changed in a manifest. A manifest with a version not in `versions` is left out of its commit.
pub fn changes_of(
    commits: &[Commit],
    versions: &Versions,
    own: &BTreeSet<Named>,
) -> Vec<ManifestChange> {
    let mine: Vec<bool> = versions.names.iter().map(|n| own.contains(n)).collect();
    let is_mine = |name: u32| mine.get(name as usize).copied().unwrap_or(false);
    let mut places: HashMap<&str, u32> = HashMap::new();
    let mut holders: Vec<BTreeSet<u32>> = vec![BTreeSet::new(); versions.names.len()];
    let mut out = Vec::new();
    for c in commits.iter().rev() {
        let mut read_files = Vec::new();
        for (path, before, after) in &c.files {
            let (Some(was), Some(now)) = (
                versions.get(path, before.as_ref()),
                versions.get(path, after.as_ref()),
            ) else {
                continue;
            };
            let next = places.len() as u32;
            let place = *places.entry(path.as_str()).or_insert(next);
            read_files.push((place, was, now));
        }
        let paths: BTreeSet<u32> = read_files.iter().map(|(place, _, _)| *place).collect();
        let mut touched: BTreeMap<u32, bool> = BTreeMap::new();
        let mut bumped: BTreeSet<u32> = BTreeSet::new();
        for (_, was, now) in &read_files {
            for &(name, wanted) in now.iter().filter(|(name, _)| !is_mine(*name)) {
                let old = was
                    .binary_search_by_key(&name, |(n, _)| *n)
                    .ok()
                    .and_then(|at| was.get(at));
                if let Some(&(_, old)) = old {
                    if old != 0 && wanted != 0 && old != wanted {
                        bumped.insert(name);
                    }
                }
            }
            for (list, held) in [(was, true), (now, false)] {
                for &(name, _) in list.iter().filter(|(name, _)| !is_mine(*name)) {
                    let before = touched.entry(name).or_insert_with(|| {
                        holders
                            .get(name as usize)
                            .is_some_and(|h| h.iter().any(|p| !paths.contains(p)))
                    });
                    *before |= held;
                }
            }
        }
        for (place, was, now) in &read_files {
            for &(name, _) in was.iter() {
                if let Some(held) = holders.get_mut(name as usize) {
                    held.remove(place);
                }
            }
            for &(name, _) in now.iter() {
                if let Some(held) = holders.get_mut(name as usize) {
                    held.insert(*place);
                }
            }
        }
        let holds = |name: u32| holders.get(name as usize).is_some_and(|h| !h.is_empty());
        let named = |list: Vec<u32>| -> Vec<Named> {
            let mut names: Vec<Named> = list
                .into_iter()
                .filter_map(|name| versions.names.get(name as usize).cloned())
                .collect();
            names.sort_unstable();
            names
        };
        let of = |had: bool| -> Vec<u32> {
            touched
                .iter()
                .filter(|(&name, &before)| before == had && holds(name) != had)
                .map(|(&name, _)| name)
                .collect()
        };
        let (added, removed) = (of(false), of(true));
        if added.is_empty() && removed.is_empty() && bumped.is_empty() {
            continue;
        }
        out.push(ManifestChange {
            at: c.at,
            bot: is_bot(&c.email) || is_bot(&c.name),
            author: c.name.clone(),
            added: named(added),
            removed: named(removed),
            bumped: named(bumped.into_iter().collect()),
        });
    }
    out
}

fn quoted_by_git(name: &[u8]) -> bool {
    name.iter()
        .any(|b| *b < 0x20 || matches!(b, b'"' | b'\\' | 0x7f))
}

fn wanted_path(name: &[u8]) -> Option<String> {
    let path = String::from_utf8_lossy(name).into_owned();
    let wanted = !quoted_by_git(name)
        && manifests::is_manifest(&path)
        && !path.split('/').any(|part| SKIPPED_PARTS.contains(&part));
    wanted.then_some(path)
}

fn names_from_git(dir: &Path, ids: &[Oid]) -> HashMap<Oid, (String, String)> {
    if ids.is_empty() {
        return HashMap::new();
    }
    let input: String = ids.iter().map(|id| format!("{}\n", id.to_hex())).collect();
    let args = [
        "log",
        "--no-walk=unsorted",
        "--stdin",
        "--format=%H%x1f%an%x1f%ae",
    ];
    let Some(out) = git(dir, &args, Some(input.into_bytes()), true) else {
        return HashMap::new();
    };
    String::from_utf8_lossy(&out)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\u{1f}');
            let id = Oid::from_hex(parts.next()?)?;
            Some((id, (parts.next()?.to_string(), parts.next()?.to_string())))
        })
        .collect()
}

/// The commits that change a manifest, as `by_log` gives them, found from the Index; None when the Index cannot be read or does not hold the whole history.
pub fn by_index(repo: &GixRepo, options: &CacheOptions) -> Option<Vec<Commit>> {
    by_index_in(repo, options, walk::ROUNDS)
}

fn by_index_in(repo: &GixRepo, options: &CacheOptions, rounds: usize) -> Option<Vec<Commit>> {
    let loaded = load(repo, options, &mut |_| {}).ok()?;
    let index = &loaded.index;
    let mut graph = CommitGraph::of(repo, options, index, loaded.lineage).ok()?;
    graph.keep(index);
    let walked = walk::walk(
        index,
        &graph.parent_table(),
        |name| manifests::named_as_manifest(&String::from_utf8_lossy(name)),
        rounds,
        |names, lookups| repo.held_at(names, lookups),
        |names, lookup| repo.held_here(names, lookup),
    )?;
    let paths: Vec<Option<String>> = walked.names.iter().map(|n| wanted_path(n)).collect();
    let mut commits = Vec::with_capacity(walked.commits.len());
    let mut unclear = Vec::new();
    for (place, changed) in walked.commits {
        let blob = |file: walk::File| file.map(|(_, id)| id.to_hex());
        let files: Vec<(String, Option<String>, Option<String>)> = changed
            .into_iter()
            .filter_map(|c| {
                let path = paths.get(c.path as usize)?.clone()?;
                Some((path, blob(c.before), blob(c.after)))
            })
            .collect();
        if files.is_empty() {
            continue;
        }
        let meta = index.commits.get(place)?;
        let by = index.authors.signature(meta.signature)?;
        if [by.name, by.email]
            .iter()
            .any(|s| s.contains(['\u{fffd}', '\u{1b}']))
        {
            unclear.push((commits.len(), meta.id));
        }
        commits.push(Commit {
            at: meta.time,
            name: by.name.trim_end().to_string(),
            email: by.email.to_string(),
            files,
        });
    }
    let ids: Vec<Oid> = unclear.iter().map(|(_, id)| *id).collect();
    let told = names_from_git(repo.path(), &ids);
    for (at, id) in unclear {
        if let (Some(commit), Some((name, email))) = (commits.get_mut(at), told.get(&id)) {
            commit.name.clone_from(name);
            commit.email.clone_from(email);
        }
    }
    Some(commits)
}

/// The commits that change a manifest, from every commit HEAD reaches with Merge Commits aside, newest first, read with `git log`.
pub fn by_log(dir: &Path) -> Option<Vec<Commit>> {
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
    let log = git(dir, &args, None, true)?;
    Some(read_log(&String::from_utf8_lossy(&log)))
}

/// The manifests' history from every commit HEAD reaches, Merge Commits aside; why not, when the clone is shallow or lacks old file contents it may not fetch. It is found from the Index, or with `git log` when there is none; what was read of it is kept in the repository's cache, so the next one reads only the versions of manifests it has not seen.
pub fn changes(
    repo: &GixRepo,
    own: &BTreeSet<Named>,
    offline: bool,
    options: &CacheOptions,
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
    let unread = || "git could not read the manifests' history".to_string();
    let head = repo
        .head_commit()
        .ok()
        .flatten()
        .ok_or_else(unread)?
        .to_hex();
    let file = repo
        .identity()
        .ok()
        .and_then(|identity| repo_dir(options, &identity))
        .map(|dir| dir.join(KEPT));
    let (known, mut versions) = file.as_deref().and_then(kept::read).unwrap_or_default();
    let (commits, mut fresh) = match known {
        Some((at, commits)) if at == head => (commits, false),
        _ => (
            by_index(repo, options)
                .or_else(|| by_log(dir))
                .ok_or_else(unread)?,
            true,
        ),
    };
    let held = versions_in(&commits);
    let unknown = |versions: &Versions| -> Vec<(&'static str, String, String)> {
        held.iter()
            .filter(|(format, blob, _)| !versions.read.contains_key(&(*format, blob.clone())))
            .cloned()
            .collect()
    };
    let new = unknown(&versions);
    if !new.is_empty() {
        fresh = true;
        read_versions(repo, &new, &mut versions);
        let lacking = unknown(&versions);
        if partial && !lacking.is_empty() {
            let ids: BTreeSet<String> = lacking.iter().map(|(_, blob, _)| blob.clone()).collect();
            fetch(dir, &ids.into_iter().collect::<Vec<_>>());
            if let Ok(repo) = GixRepo::open(dir) {
                read_versions(&repo, &lacking, &mut versions);
            }
        }
    }
    if let (true, Some(file)) = (fresh, file) {
        let _ = kept::write(&file, &head, &commits, &held, &versions);
    }
    Ok(changes_of(&commits, &versions, own))
}

#[cfg(test)]
#[path = "../tests/unit/manifest_history.rs"]
mod tests;
