use std::collections::HashMap;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use commitscape_forge::manifests;
use commitscape_report::sections::deps::Named;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::{Commit, Versions};

const LAYOUT: u32 = 1;

pub type Known = (Option<(String, Vec<Commit>)>, Versions);

type KeptCommit = (i64, u32, Vec<(u32, u32, u32)>);
type KeptVersion = (u32, u32, Vec<(u32, u32)>);

#[derive(Serialize, Deserialize)]
struct Kept {
    layout: u32,
    head: String,
    paths: Vec<String>,
    blobs: Vec<String>,
    people: Vec<(String, String)>,
    commits: Vec<KeptCommit>,
    names: Vec<Named>,
    wanted: Vec<String>,
    read: Vec<KeptVersion>,
}

#[derive(Default)]
struct Places<T> {
    list: Vec<T>,
    places: HashMap<T, u32>,
}

impl<T: Clone + Eq + std::hash::Hash> Places<T> {
    fn of(&mut self, item: &T) -> u32 {
        if let Some(&at) = self.places.get(item) {
            return at;
        }
        let at = self.list.len() as u32;
        self.list.push(item.clone());
        self.places.insert(item.clone(), at);
        at
    }
}

/// What the last reading of a repository's manifest history kept: its commits with the head they were read at, and what each version of a manifest declares.
pub fn read(file: &Path) -> Option<Known> {
    let kept: Kept = unpacked(file)?;
    if kept.layout != LAYOUT {
        return None;
    }
    let blob = |at: u32| -> Option<Option<String>> {
        match (at as usize).checked_sub(1) {
            None => Some(None),
            Some(at) => kept.blobs.get(at).cloned().map(Some),
        }
    };
    let commits = kept
        .commits
        .iter()
        .map(|(at, by, files)| {
            let (name, email) = kept.people.get(*by as usize)?.clone();
            Some(Commit {
                at: *at,
                name,
                email,
                files: files
                    .iter()
                    .map(|(path, before, after)| {
                        let path = kept.paths.get(*path as usize)?.clone();
                        Some((path, blob(*before)?, blob(*after)?))
                    })
                    .collect::<Option<Vec<_>>>()?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let mut versions = Versions::default();
    for (path, id, declared) in &kept.read {
        let format = manifests::format_of(kept.paths.get(*path as usize)?)?;
        versions
            .read
            .insert((format, blob(*id)??), declared.clone());
    }
    versions.name_places = (0..)
        .zip(&kept.names)
        .map(|(at, n)| (n.clone(), at))
        .collect();
    versions.wanted_places = (1..)
        .zip(&kept.wanted)
        .map(|(at, w)| (w.clone(), at))
        .collect();
    versions.names = kept.names;
    versions.wanted = kept.wanted;
    Some((Some((kept.head, commits)), versions))
}

/// Keeps a reading of a repository's manifest history: its commits, and what each version of a manifest they hold declares.
pub fn write(
    file: &Path,
    head: &str,
    commits: &[Commit],
    held: &[(&'static str, String, String)],
    versions: &Versions,
) -> anyhow::Result<()> {
    let mut paths: Places<String> = Places::default();
    let mut blobs: Places<String> = Places::default();
    let mut people: Places<(String, String)> = Places::default();
    let mut kept_commits: Vec<KeptCommit> = Vec::with_capacity(commits.len());
    for c in commits {
        let by = people.of(&(c.name.clone(), c.email.clone()));
        let mut blob = |id: &Option<String>| id.as_ref().map_or(0, |id| blobs.of(id) + 1);
        let files = c
            .files
            .iter()
            .map(|(path, before, after)| (paths.of(path), blob(before), blob(after)))
            .collect();
        kept_commits.push((c.at, by, files));
    }
    let read = held
        .iter()
        .filter_map(|(format, blob, path)| {
            let declared = versions.read.get(&(*format, blob.clone()))?;
            Some((paths.of(path), blobs.of(blob) + 1, declared.clone()))
        })
        .collect();
    let kept = Kept {
        layout: LAYOUT,
        head: head.to_string(),
        paths: paths.list,
        blobs: blobs.list,
        people: people.list,
        commits: kept_commits,
        names: versions.names.clone(),
        wanted: versions.wanted.clone(),
        read,
    };
    pack(file, &kept)
}

/// The value a file holds as gzipped JSON, if it holds one.
pub fn unpacked<T: DeserializeOwned>(file: &Path) -> Option<T> {
    let mut text = Vec::new();
    GzDecoder::new(BufReader::new(std::fs::File::open(file).ok()?))
        .read_to_end(&mut text)
        .ok()?;
    serde_json::from_slice(&text).ok()
}

/// Writes a value to a file as gzipped JSON, whole or not at all.
pub fn pack<T: Serialize>(file: &Path, value: &T) -> anyhow::Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let writing = file.with_extension("writing");
    let out = BufWriter::new(std::fs::File::create(&writing)?);
    let mut packed = BufWriter::new(GzEncoder::new(out, Compression::fast()));
    serde_json::to_writer(&mut packed, value)?;
    packed
        .into_inner()
        .map_err(std::io::IntoInnerError::into_error)?
        .finish()?
        .flush()?;
    std::fs::rename(&writing, file)?;
    Ok(())
}
