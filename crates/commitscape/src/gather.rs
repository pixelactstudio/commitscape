use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use clap::Args;
use commitscape_core::Oid;
use commitscape_forge::depfacts;
use commitscape_forge::manifests::{self, Ecosystem};
use commitscape_forge::registry::Registries;
use commitscape_forge::{GitHub, GitHubClient, Remote};
use commitscape_index::{GixRepo, RepoSource};
use commitscape_report::sections::deps::{
    self, Declaration, Dependencies, DepsGitHub, History, Registered,
};
use commitscape_report::sections::owners_file::{self, OwnersFile};
use commitscape_report::sections::responses::{self, IssueTimes, PullTimes, Responses};
use serde_json::Value;

#[derive(Args)]
pub struct GatherArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// Where to write the answers, as one JSON object.
    #[arg(long, value_name = "FILE")]
    out: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitHubAsked {
    Read,
    NotAsked(String),
    Failed(String),
}

impl GitHubAsked {
    /// One word for whether GitHub answered: `read`, `not_asked` or `failed`.
    pub fn word(&self) -> &'static str {
        match self {
            GitHubAsked::Read => "read",
            GitHubAsked::NotAsked(_) => "not_asked",
            GitHubAsked::Failed(_) => "failed",
        }
    }
}

pub struct Gathered {
    pub answers: BTreeMap<String, Value>,
    pub github: GitHubAsked,
}

/// The GitHub repository a clone's default remote names, if any.
pub fn remote_of(repo: &GixRepo) -> Option<Remote> {
    Remote::parse(&repo.remote_url()?)
}

fn responses_of(github: &GitHub, read_at: i64) -> Responses {
    let issues: Vec<IssueTimes> = github
        .recent_issues
        .iter()
        .map(|i| IssueTimes {
            created: i.created,
            answered: i.first_answer,
        })
        .collect();
    let pulls: Vec<PullTimes> = github
        .recent_pulls
        .iter()
        .map(|p| PullTimes {
            created: p.created,
            reviewed: p.first_review,
            merged: p.merged,
        })
        .collect();
    Responses::of(read_at, github.archived, github.stars, &issues, &pulls)
}

/// How quickly a repository's GitHub issues and pull requests are answered, as the Section `/api/responses?` (null when GitHub could not be asked), with whether GitHub answered: `remote` names it on GitHub, else its default remote does.
pub fn responses(
    repo: &GixRepo,
    remote: Option<&Remote>,
    github: Option<&GitHubClient>,
) -> (Value, GitHubAsked) {
    let found = remote.cloned().or_else(|| remote_of(repo));
    match (found, github) {
        (None, _) => (
            Value::Null,
            GitHubAsked::NotAsked("it has no GitHub remote".into()),
        ),
        (Some(_), None) => (Value::Null, GitHubAsked::NotAsked(NO_TOKEN.into())),
        (Some(remote), Some(client)) => match GitHub::responses(client, &remote) {
            Ok(g) => (
                serde_json::to_value(responses_of(&g, crate::now())).unwrap_or(Value::Null),
                GitHubAsked::Read,
            ),
            Err(e) => (Value::Null, GitHubAsked::Failed(e.to_string())),
        },
    }
}

const NO_TOKEN: &str = "there is no GitHub token: set GITHUB_TOKEN or GH_TOKEN, or sign in with gh";

const SKIPPED_PARTS: [&str; 5] = [
    "fixtures",
    "testdata",
    "__fixtures__",
    "examples",
    "example",
];

fn read_blob(repo: &GixRepo, id: Oid) -> Option<Vec<u8>> {
    repo.blob(id).or_else(|| {
        let out = std::process::Command::new("git")
            .arg("-C")
            .arg(repo.path())
            .args(["cat-file", "blob", &id.to_hex()])
            .stderr(std::process::Stdio::null())
            .output()
            .ok()?;
        out.status.success().then_some(out.stdout)
    })
}

/// Every manifest and lockfile at HEAD with its bytes, reading a blob a partial clone lacks with `git cat-file`, which fetches it.
pub fn manifest_files(repo: &GixRepo) -> Vec<(String, Vec<u8>)> {
    let Ok(files) = repo.head_files() else {
        return Vec::new();
    };
    files
        .into_iter()
        .filter(|f| !f.symlink)
        .filter_map(|f| {
            let path = String::from_utf8(f.path).ok()?;
            let wanted = (manifests::is_manifest(&path) || manifests::is_lockfile(&path))
                && !path.split('/').any(|part| SKIPPED_PARTS.contains(&part));
            if !wanted {
                return None;
            }
            Some((path, read_blob(repo, f.blob)?))
        })
        .collect()
}

/// The repository's CODEOWNERS file at HEAD, from the first place GitHub looks for one that holds it: `.github/`, the root, then `docs/`.
pub fn owners_at_head(repo: &GixRepo) -> Option<OwnersFile> {
    let files = repo.head_files().ok()?;
    owners_file::PLACES.iter().find_map(|place| {
        let f = files
            .iter()
            .find(|f| !f.symlink && f.path.as_slice() == place.as_bytes())?;
        let bytes = read_blob(repo, f.blob)?;
        Some(OwnersFile {
            path: (*place).to_string(),
            text: String::from_utf8_lossy(&bytes).into_owned(),
        })
    })
}

fn named(eco: Ecosystem, name: &str) -> (String, String) {
    (eco.word().to_string(), name.to_string())
}

fn slug_of(remote: &Remote) -> String {
    format!("{}/{}", remote.owner, remote.name)
}

/// The Section `/api/deps?` of a repository's manifests and lockfiles: asks the registries when `registries` is given, and GitHub about each dependency's repository when `github` holds a client (else it holds why GitHub is not asked).
pub fn dependencies(
    files: &[(String, Vec<u8>)],
    registries: Option<&Registries>,
    github: Result<&GitHubClient, String>,
    now: i64,
) -> (Dependencies, GitHubAsked) {
    let own: BTreeSet<(String, String)> = files
        .iter()
        .filter_map(|(path, bytes)| manifests::own_name(path, bytes))
        .map(|(eco, name)| named(eco, &name))
        .collect();
    let mut declared = Vec::new();
    let mut pinned: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    for (path, bytes) in files {
        if manifests::is_manifest(path) {
            declared.extend(
                manifests::parse(path, bytes)
                    .into_iter()
                    .filter(|d| !own.contains(&named(d.ecosystem, &d.name)))
                    .map(|d| Declaration {
                        ecosystem: d.ecosystem.word().to_string(),
                        name: d.name,
                        wanted: d.wanted,
                        dev: d.dev,
                        manifest: path.clone(),
                    }),
            );
        }
        if manifests::is_lockfile(path) {
            for (eco, name, version) in manifests::resolve(path, bytes) {
                pinned.entry(named(eco, &name)).or_default().push(version);
            }
        }
    }
    let versioned: BTreeSet<(String, String)> = declared
        .iter()
        .filter(|d| !d.wanted.is_empty())
        .map(|d| (d.ecosystem.clone(), d.name.clone()))
        .collect();
    declared.retain(|d| {
        d.ecosystem != Ecosystem::Cargo.word()
            || versioned.contains(&(d.ecosystem.clone(), d.name.clone()))
    });
    let mut asked: Vec<(Ecosystem, String)> = Vec::new();
    let mut wanted: BTreeMap<(String, String), String> = BTreeMap::new();
    for d in &declared {
        let key = (d.ecosystem.clone(), d.name.clone());
        let entry = wanted.entry(key).or_default();
        if entry.is_empty() {
            entry.clone_from(&d.wanted);
        }
    }
    let resolved: BTreeMap<(String, String), String> = wanted
        .iter()
        .filter_map(|(key, want)| {
            let versions: Vec<&str> = pinned.get(key)?.iter().map(String::as_str).collect();
            Some((key.clone(), manifests::pick(want, &versions)?.to_string()))
        })
        .collect();
    let ecosystems = [
        Ecosystem::Npm,
        Ecosystem::Cargo,
        Ecosystem::Go,
        Ecosystem::Python,
    ];
    for (eco, name) in wanted.keys() {
        if let Some(e) = ecosystems.iter().find(|e| e.word() == eco) {
            asked.push((*e, name.clone()));
        }
    }
    let mut registry: BTreeMap<(String, String), Registered> = BTreeMap::new();
    let mut remotes: BTreeMap<String, Remote> = BTreeMap::new();
    if let Some(registries) = registries {
        for ((eco, name), found) in asked.iter().zip(registries.packages(&asked)) {
            let Ok(p) = found else { continue };
            if let Some(r) = &p.repo {
                remotes.insert(depfacts::slug(r), r.clone());
            }
            registry.insert(
                named(*eco, name),
                Registered {
                    latest: p.latest,
                    latest_at: p.latest_at,
                    deprecated: p.deprecated,
                    repo: p.repo.as_ref().map(slug_of),
                },
            );
        }
    }
    let (word, histories, asked_github) = match github {
        Err(why) => (
            DepsGitHub::NotAsked,
            BTreeMap::new(),
            GitHubAsked::NotAsked(why),
        ),
        Ok(client) => {
            let list: Vec<Remote> = remotes.into_values().collect();
            match depfacts::fetch(client, &list, now) {
                Ok(facts) => (
                    DepsGitHub::Read,
                    facts
                        .into_iter()
                        .map(|(slug, f)| {
                            let commits = f.commits.iter().map(|c| (c.at, c.person())).collect();
                            (
                                slug,
                                History {
                                    archived: f.archived,
                                    latest_release: f.latest_release,
                                    commits,
                                    sampled: f.sampled,
                                },
                            )
                        })
                        .collect(),
                    GitHubAsked::Read,
                ),
                Err(e) => (
                    DepsGitHub::Failed,
                    BTreeMap::new(),
                    GitHubAsked::Failed(e.to_string()),
                ),
            }
        }
    };
    (
        Dependencies::of(&declared, &resolved, &registry, word, &histories, now),
        asked_github,
    )
}

/// Every Gathered Section of a repository, with whether GitHub answered: `remote` names it on GitHub (else its default remote does), and `github` asks with a token. A Section nobody could ask is null.
pub fn gathered(
    repo: &GixRepo,
    remote: Option<&Remote>,
    github: Option<&GitHubClient>,
) -> Gathered {
    let (answer, asked) = responses(repo, remote, github);
    let files = manifest_files(repo);
    let (deps, deps_asked) = dependencies(
        &files,
        Some(&Registries::new()),
        github.ok_or_else(|| NO_TOKEN.to_string()),
        crate::now(),
    );
    let asked = match (asked, deps_asked) {
        (GitHubAsked::Read, GitHubAsked::Failed(why)) => GitHubAsked::Failed(why),
        (asked, _) => asked,
    };
    Gathered {
        answers: BTreeMap::from([
            (responses::KEY.to_string(), answer),
            (
                deps::KEY.to_string(),
                serde_json::to_value(deps).unwrap_or(Value::Null),
            ),
            (
                owners_file::KEY.to_string(),
                serde_json::to_value(owners_at_head(repo)).unwrap_or(Value::Null),
            ),
        ]),
        github: asked,
    }
}

/// `commitscape gather`: writes a repository's Gathered Sections as one JSON object, and says on stderr whether GitHub answered.
pub fn run(args: GatherArgs) -> anyhow::Result<()> {
    let repo = GixRepo::open(&args.repo)?;
    let client = GitHubClient::from_env();
    let g = gathered(&repo, None, client.as_ref());
    std::fs::write(&args.out, serde_json::to_vec(&g.answers)?)?;
    let why = match &g.github {
        GitHubAsked::Read => String::new(),
        GitHubAsked::NotAsked(why) | GitHubAsked::Failed(why) => format!(": {why}"),
    };
    eprintln!("github: {}{why}", g.github.word());
    println!("wrote {}", args.out.display());
    Ok(())
}
