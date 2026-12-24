use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use clap::Args;
use commitscape_core::Oid;
use commitscape_forge::manifests::{self, Ecosystem};
use commitscape_forge::registry::{Registries, RegistryError};
use commitscape_forge::signals::Listed;
use commitscape_forge::{depfacts, osv};
use commitscape_forge::{GitHub, GitHubClient, Remote};
use commitscape_index::{default_cache_root, repo_dir, CacheOptions, GixRepo, RepoSource};
use commitscape_report::sections::deps::{
    self, Declaration, Dependencies, DepsGitHub, Facts, History, ManifestChange, Registered,
};
use commitscape_report::sections::owners_file::{self, OwnersFile};
use commitscape_report::sections::responses::{self, IssueTimes, PullTimes, Responses};
use commitscape_report::sections::signals::{
    self, CommunityStandards, CountPoint, GrowthLine, PackageDependents, ScoreCheck, Scorecard,
    SignalPart, Signals, StandardFile,
};
use serde_json::Value;

use crate::manifest_history::{self, kept};

const KEPT: &str = "registries";

#[derive(Args)]
pub struct GatherArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// Where to write the answers, as one JSON object.
    #[arg(long, value_name = "FILE")]
    out: PathBuf,

    /// Where to write the answers that are ready while the dependencies are
    /// still asked about.
    #[arg(long, value_name = "FILE")]
    early: Option<PathBuf>,

    /// The answers of an earlier gather, for what nobody answers now.
    #[arg(long, value_name = "FILE")]
    before: Option<PathBuf>,

    /// Where the index cache is, for the manifests' history. Defaults to
    /// COMMITSCAPE_CACHE_DIR, then the platform's cache directory.
    #[arg(long, value_name = "DIR")]
    cache_dir: Option<PathBuf>,

    /// Name the cache by this key instead of the repository's path.
    #[arg(long, value_name = "KEY")]
    cache_key: Option<String>,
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
    responses_from(remote.cloned().or_else(|| remote_of(repo)).as_ref(), github)
}

fn responses_from(remote: Option<&Remote>, github: Option<&GitHubClient>) -> (Value, GitHubAsked) {
    match (remote, github) {
        (None, _) => (
            Value::Null,
            GitHubAsked::NotAsked("it has no GitHub remote".into()),
        ),
        (Some(_), None) => (Value::Null, GitHubAsked::NotAsked(NO_TOKEN.into())),
        (Some(remote), Some(client)) => match GitHub::responses(client, remote) {
            Ok(g) => (
                serde_json::to_value(responses_of(&g, crate::now())).unwrap_or(Value::Null),
                GitHubAsked::Read,
            ),
            Err(e) => (Value::Null, GitHubAsked::Failed(e.to_string())),
        },
    }
}

const NO_TOKEN: &str = "there is no GitHub token: set GITHUB_TOKEN or GH_TOKEN, or sign in with gh";

pub(crate) const SKIPPED_PARTS: [&str; 5] = [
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

/// Every manifest and lockfile at HEAD with its bytes; those a partial clone lacks are fetched together, and one still missing is read with `git cat-file`, which fetches it.
pub fn manifest_files(repo: &GixRepo) -> Vec<(String, Vec<u8>)> {
    let Ok(files) = repo.head_files() else {
        return Vec::new();
    };
    let wanted: Vec<(String, Oid)> = files
        .into_iter()
        .filter(|f| !f.symlink)
        .filter_map(|f| {
            let path = String::from_utf8(f.path).ok()?;
            let wanted = (manifests::is_manifest(&path) || manifests::is_lockfile(&path))
                && !path.split('/').any(|part| SKIPPED_PARTS.contains(&part));
            wanted.then_some((path, f.blob))
        })
        .collect();
    let blobs: Vec<Oid> = wanted.iter().map(|(_, blob)| *blob).collect();
    let read: Mutex<BTreeMap<usize, Vec<u8>>> = Mutex::default();
    let keep = |at: usize, bytes: &[u8]| {
        read.lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(at, bytes.to_vec());
    };
    let lacking = repo.blobs_held(&blobs, &keep);
    if !lacking.is_empty() && repo.is_partial() {
        let missing: Vec<Oid> = lacking
            .iter()
            .filter_map(|&i| blobs.get(i))
            .copied()
            .collect();
        let names: Vec<String> = missing.iter().map(|id| id.to_hex()).collect();
        manifest_history::fetch(repo.path(), &names);
        if let Ok(repo) = GixRepo::open(repo.path()) {
            repo.blobs_held(&missing, &|i, bytes| {
                if let Some(&at) = lacking.get(i) {
                    keep(at, bytes);
                }
            });
        }
    }
    let mut read = read.into_inner().unwrap_or_else(|e| e.into_inner());
    wanted
        .into_iter()
        .enumerate()
        .filter_map(|(i, (path, blob))| {
            Some((path, read.remove(&i).or_else(|| read_blob(repo, blob))?))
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

/// The packages a repository's manifests and workspaces define themselves, which are never its dependencies.
pub fn own_names(files: &[(String, Vec<u8>)]) -> BTreeSet<(String, String)> {
    files
        .iter()
        .filter_map(|(path, bytes)| manifests::own_name(path, bytes))
        .map(|(eco, name)| named(eco, &name))
        .collect()
}

fn osv_version(eco: Ecosystem, version: &str) -> String {
    match eco {
        Ecosystem::Go | Ecosystem::Actions | Ecosystem::Composer => {
            version.trim_start_matches('v').to_string()
        }
        _ => version.to_string(),
    }
}

fn vulns_of(
    registries: &Registries,
    used: &[(Ecosystem, String, String)],
) -> Result<BTreeMap<(String, String), Vec<deps::Vuln>>, String> {
    let queries: Vec<osv::Query> = used
        .iter()
        .map(|(eco, name, version)| osv::Query {
            ecosystem: *eco,
            name: name.clone(),
            version: osv_version(*eco, version),
        })
        .collect();
    let found = registries.advisories(&queries).map_err(|e| e.to_string())?;
    Ok(used
        .iter()
        .zip(queries.iter().zip(found))
        .filter(|(_, (_, advisories))| !advisories.is_empty())
        .map(|((eco, name, _), (query, advisories))| {
            let mut vulns: Vec<deps::Vuln> = advisories
                .into_iter()
                .map(|a| deps::Vuln {
                    fixed: a.fixed_for(*eco, name, &query.version),
                    severity: deps::Severity::of_word(a.severity.as_deref()),
                    id: a.id,
                    aliases: a.aliases,
                    summary: a.summary,
                    score: a.score,
                    published: a.published,
                })
                .collect();
            vulns.sort_by(|a, b| a.severity.cmp(&b.severity).then_with(|| a.id.cmp(&b.id)));
            (named(*eco, name), vulns)
        })
        .collect())
}

/// What an earlier gather's `/api/deps?` said of each package; a package it cannot be read for is left out.
fn known_before(before: Option<&Value>) -> BTreeMap<(String, String), deps::Dependency> {
    before
        .and_then(|b| b.get(deps::KEY)?.get("packages")?.as_array())
        .into_iter()
        .flatten()
        .filter_map(|p| serde_json::from_value::<deps::Dependency>(p.clone()).ok())
        .map(|d| ((d.ecosystem.clone(), d.name.clone()), d))
        .collect()
}

type Registry = BTreeMap<(String, String), Registered>;

/// Temporary: says how long a part took when COMMITSCAPE_TIMINGS is set.
fn timed<T>(what: &str, part: impl FnOnce() -> T) -> T {
    let began = std::time::Instant::now();
    let done = part();
    if std::env::var_os("COMMITSCAPE_TIMINGS").is_some() {
        eprintln!("timing {what}: {:.2} s", began.elapsed().as_secs_f64());
    }
    done
}

fn finished<T>(running: std::thread::ScopedJoinHandle<'_, T>) -> T {
    running
        .join()
        .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
}

fn registered_of(
    registries: Option<&Registries>,
    asked: &[(Ecosystem, String, Option<String>)],
    before: &BTreeMap<(String, String), deps::Dependency>,
    remotes: &mut BTreeMap<String, Remote>,
) -> (Registry, BTreeSet<(String, String)>) {
    let mut registry = Registry::new();
    let mut unanswered = BTreeSet::new();
    let Some(registries) = registries else {
        return (registry, unanswered);
    };
    for ((eco, name, _), found) in asked.iter().zip(registries.packages(asked)) {
        let p = match found {
            Ok(p) => p,
            Err(RegistryError::NotFound(_)) => continue,
            Err(_) => {
                let key = named(*eco, name);
                match before.get(&key).and_then(deps::Dependency::registered) {
                    Some(known) => {
                        if let Some(r) = known
                            .repo
                            .as_deref()
                            .and_then(|r| Remote::parse(&format!("https://github.com/{r}")))
                        {
                            remotes.insert(depfacts::slug(&r), r);
                        }
                        registry.insert(key, known);
                    }
                    None => {
                        unanswered.insert(key);
                    }
                }
                continue;
            }
        };
        if let Some(r) = &p.repo {
            remotes.insert(depfacts::slug(r), r.clone());
        }
        registry.insert(
            named(*eco, name),
            Registered {
                latest: p.latest,
                latest_at: p.latest_at,
                deprecated: p.deprecated,
                deprecation: p.deprecation,
                licence: p.licence,
                downloads: p.downloads,
                downloads_days: p.downloads_days,
                versions: p.versions.into_iter().map(|v| (v.version, v.at)).collect(),
                repo: p.repo.as_ref().map(slug_of),
            },
        );
    }
    (registry, unanswered)
}

fn advisories_of(
    registries: Option<&Registries>,
    used: &[(Ecosystem, String, String)],
) -> (DepsGitHub, BTreeMap<(String, String), Vec<deps::Vuln>>) {
    match registries.map(|r| vulns_of(r, used)) {
        None => (DepsGitHub::NotAsked, BTreeMap::new()),
        Some(Ok(found)) => (DepsGitHub::Read, found),
        Some(Err(why)) => {
            eprintln!("OSV did not answer: {why}");
            (DepsGitHub::Failed, BTreeMap::new())
        }
    }
}

type Repositories = (
    DepsGitHub,
    BTreeMap<String, History>,
    BTreeSet<String>,
    GitHubAsked,
);

fn repositories_of(
    github: Result<&GitHubClient, String>,
    registries: Option<&Registries>,
    remotes: BTreeMap<String, Remote>,
    now: i64,
) -> Repositories {
    let client = match github {
        Ok(client) => client,
        Err(why) => {
            return (
                DepsGitHub::NotAsked,
                BTreeMap::new(),
                BTreeSet::new(),
                GitHubAsked::NotAsked(why),
            )
        }
    };
    let slugs: BTreeSet<String> = remotes.keys().cloned().collect();
    let list: Vec<Remote> = remotes.into_values().collect();
    let none = BTreeMap::new();
    let known = registries.map_or(&none, Registries::repositories);
    match depfacts::fetch(client, &list, now, known) {
        Ok((facts, unread)) => {
            if let Some(registries) = registries {
                let keep = |slug: &String| {
                    let facts = facts.get(slug).or_else(|| known.get(slug))?;
                    Some((slug.clone(), facts.clone()))
                };
                registries.keep_repositories(slugs.iter().filter_map(keep).collect());
            }
            let histories = facts
                .into_iter()
                .map(|(slug, f)| {
                    let commits = f.commits.iter().map(|c| (c.at, c.person())).collect();
                    let history = History {
                        archived: f.archived,
                        latest_release: f.latest_release,
                        latest_tag: f.latest_tag,
                        commits,
                        sampled: f.sampled,
                    };
                    (slug, history)
                })
                .collect();
            (DepsGitHub::Read, histories, unread, GitHubAsked::Read)
        }
        Err(e) => (
            DepsGitHub::Failed,
            BTreeMap::new(),
            slugs,
            GitHubAsked::Failed(e.to_string()),
        ),
    }
}

/// The Section `/api/deps?` of a repository's manifests and lockfiles: asks the registries and OSV when `registries` is given, and GitHub about each dependency's repository when `github` holds a client (else it holds why GitHub is not asked); `changes` reads the manifests' history, or says why it was not read, while they are asked; `before` holds the answers of an earlier gather, for what nobody answers now.
pub fn dependencies(
    files: &[(String, Vec<u8>)],
    changes: impl FnOnce() -> Result<Vec<ManifestChange>, String>,
    registries: Option<&Registries>,
    github: Result<&GitHubClient, String>,
    now: i64,
    before: Option<&Value>,
) -> (Dependencies, GitHubAsked) {
    let before = known_before(before);
    let own = own_names(files);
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
    let mut asked: Vec<(Ecosystem, String, Option<String>)> = Vec::new();
    let mut used: Vec<(Ecosystem, String, String)> = Vec::new();
    let mut remotes: BTreeMap<String, Remote> = BTreeMap::new();
    for ((eco, name), want) in &wanted {
        let Some(e) = Ecosystem::of_word(eco) else {
            continue;
        };
        let version = deps::used_version(
            eco,
            want,
            resolved
                .get(&(eco.clone(), name.clone()))
                .map(String::as_str),
        );
        if let Some(v) = version {
            used.push((e, name.clone(), v.to_string()));
        }
        if e == Ecosystem::Actions {
            if let Some(r) = Remote::parse(&format!("https://github.com/{name}")) {
                remotes.insert(depfacts::slug(&r), r);
            }
        } else {
            asked.push((e, name.clone(), version.map(str::to_string)));
        }
    }
    let ((registered, repositories, (osv, vulns)), changes) = std::thread::scope(|scope| {
        let asking = scope.spawn(|| {
            std::thread::scope(|scope| {
                let advisories =
                    scope.spawn(|| timed("advisories", || advisories_of(registries, &used)));
                let registered = timed("registries", || {
                    registered_of(registries, &asked, &before, &mut remotes)
                });
                if std::env::var_os("COMMITSCAPE_TIMINGS").is_some() {
                    eprintln!(
                        "asked {} packages, {} repositories",
                        asked.len(),
                        remotes.len()
                    );
                }
                let repositories = timed("repositories", || {
                    repositories_of(github, registries, remotes, now)
                });
                (registered, repositories, finished(advisories))
            })
        });
        let changes = timed("history", changes);
        (finished(asking), changes)
    });
    let (registry, unanswered) = registered;
    let (word, histories, unread, asked_github) = repositories;
    let facts = Facts {
        resolved,
        registry,
        unanswered,
        github: word,
        repos: histories,
        unread,
        osv,
        vulns,
        changes,
        before,
    };
    (Dependencies::of(&declared, &facts, now), asked_github)
}

fn line_of(g: commitscape_forge::signals::Growth) -> GrowthLine {
    GrowthLine {
        total: g.total,
        listed: g.listed,
        sampled: g.sampled,
        points: g
            .points
            .into_iter()
            .map(|(at, count)| CountPoint { at, count })
            .collect(),
    }
}

type Grown = Result<commitscape_forge::signals::Growth, String>;

fn growths(client: &GitHubClient, remote: &Remote, now: i64) -> (Grown, Grown) {
    use commitscape_forge::signals::{counts, listing};
    let (counted, stars, forks) = std::thread::scope(|scope| {
        let stars = scope.spawn(|| listing(client, remote, Listed::Stars));
        let forks = scope.spawn(|| listing(client, remote, Listed::Forks));
        (counts(client, remote), finished(stars), finished(forks))
    });
    match counted {
        Ok((starred, forked)) => (
            stars.and_then(|list| list.growth(starred, now)),
            forks.and_then(|list| list.growth(forked, now)),
        ),
        Err(why) => (Err(why.clone()), Err(why)),
    }
}

/// The Section `/api/signals?` of a repository on GitHub, null when it has none: its OpenSSF Scorecard result and how many packages depend on the packages it publishes (deps.dev), and with a GitHub token its community standards and its stars and forks over time. Each part not read says why.
pub fn signals(
    remote: Option<&Remote>,
    github: Option<&GitHubClient>,
    own: &BTreeSet<(String, String)>,
    registries: &Registries,
    now: i64,
) -> Value {
    use commitscape_forge::signals as outside;
    let Some(remote) = remote else {
        return Value::Null;
    };
    let mut s = Signals::of(now);
    let published: Vec<(Ecosystem, String)> = own
        .iter()
        .filter_map(|(eco, name)| Some((Ecosystem::of_word(eco)?, name.clone())))
        .collect();
    let (scored, dependents, hosted) = std::thread::scope(|scope| {
        let scored = scope.spawn(|| outside::scorecard(registries, remote));
        let dependents = scope.spawn(|| outside::dependents(registries, remote, &published));
        let hosted = github.map(|client| {
            let community = scope.spawn(move || outside::community(client, remote));
            let (stars, forks) = growths(client, remote, now);
            (finished(community), stars, forks)
        });
        (finished(scored), finished(dependents), hosted)
    });
    match scored {
        Ok(Some(score)) => {
            s.scorecard = Some(Scorecard {
                date: score.date,
                score: score.score,
                commit: score.commit,
                url: signals::scorecard_url(&remote.owner, &remote.name),
                checks: score
                    .checks
                    .into_iter()
                    .map(|c| ScoreCheck {
                        name: c.name,
                        score: c.score,
                        reason: c.reason,
                        url: c.url,
                    })
                    .collect(),
            });
        }
        Ok(None) => s.lacks(
            SignalPart::Scorecard,
            "Not scored: OpenSSF Scorecard holds no result for this repository",
        ),
        Err(e) => s.lacks(
            SignalPart::Scorecard,
            format!("OpenSSF Scorecard could not be read: {e}"),
        ),
    }
    match dependents {
        Ok(found) => {
            s.dependents = Some(
                found
                    .into_iter()
                    .map(|u| PackageDependents {
                        ecosystem: u.ecosystem.word().to_string(),
                        name: u.name,
                        version: u.version,
                        direct: u.direct,
                        indirect: u.indirect,
                        total: u.total,
                    })
                    .collect(),
            );
        }
        Err(why) => s.lacks(SignalPart::Dependents, why),
    }
    let Some((community, stars, forks)) = hosted else {
        for part in [SignalPart::Community, SignalPart::Stars, SignalPart::Forks] {
            s.lacks(part, NO_TOKEN);
        }
        return serde_json::to_value(s).unwrap_or(Value::Null);
    };
    match community {
        Ok(health) => {
            s.community = Some(CommunityStandards {
                health: health.percentage,
                files: health
                    .files
                    .into_iter()
                    .map(|f| StandardFile {
                        name: f.name.to_string(),
                        found: f.found,
                        url: f.url,
                    })
                    .collect(),
            });
        }
        Err(why) => s.lacks(SignalPart::Community, why),
    }
    match stars {
        Ok(g) => s.stars = Some(line_of(g)),
        Err(why) => s.lacks(SignalPart::Stars, why),
    }
    match forks {
        Ok(g) => s.forks = Some(line_of(g)),
        Err(why) => s.lacks(SignalPart::Forks, why),
    }
    serde_json::to_value(s).unwrap_or(Value::Null)
}

/// Every Gathered Section of a repository, with whether GitHub answered: `remote` names it on GitHub (else its default remote does), `github` asks with a token, and `before` holds the answers of an earlier gather, for the packages nobody answers about now. A Section nobody could ask is null. The Sections that are ready before the dependencies are written to `early`.
pub fn gathered(
    repo: &GixRepo,
    remote: Option<&Remote>,
    github: Option<&GitHubClient>,
    before: Option<&Value>,
    options: &CacheOptions,
    early: Option<&Path>,
) -> Gathered {
    let found = remote.cloned().or_else(|| remote_of(repo));
    let files = manifest_files(repo);
    let own = own_names(&files);
    let now = crate::now();
    let file = repo
        .identity()
        .ok()
        .and_then(|identity| repo_dir(options, &identity))
        .map(|dir| dir.join(KEPT));
    let registries =
        Registries::knowing(file.as_deref().and_then(kept::unpacked).unwrap_or_default());
    let owners = serde_json::to_value(owners_at_head(repo)).unwrap_or(Value::Null);
    let ((mut answers, asked), (deps, deps_asked)) = std::thread::scope(|scope| {
        let others = scope.spawn(|| {
            let ((answer, asked), signalled) = std::thread::scope(|scope| {
                let signalled = scope.spawn(|| {
                    timed("signals", || {
                        signals(found.as_ref(), github, &own, &registries, now)
                    })
                });
                let answered = timed("responses", || responses_from(found.as_ref(), github));
                (answered, finished(signalled))
            });
            let answers = BTreeMap::from([
                (responses::KEY.to_string(), answer),
                (owners_file::KEY.to_string(), owners),
                (signals::KEY.to_string(), signalled),
            ]);
            if let Some(path) = early {
                let _ = write_whole(path, &answers);
            }
            (answers, asked)
        });
        let deps = dependencies(
            &files,
            || manifest_history::changes(repo, &own, false, options),
            Some(&registries),
            github.ok_or_else(|| NO_TOKEN.to_string()),
            now,
            before,
        );
        (finished(others), deps)
    });
    answers.insert(
        deps::KEY.to_string(),
        serde_json::to_value(deps).unwrap_or(Value::Null),
    );
    if let Some(file) = file {
        let _ = kept::pack(&file, &registries.kept());
    }
    let asked = match (asked, deps_asked) {
        (GitHubAsked::Read, GitHubAsked::Failed(why)) => GitHubAsked::Failed(why),
        (asked, _) => asked,
    };
    Gathered {
        answers,
        github: asked,
    }
}

fn write_whole(path: &Path, answers: &BTreeMap<String, Value>) -> std::io::Result<()> {
    let half = path.with_extension("half");
    std::fs::write(&half, serde_json::to_vec(answers)?)?;
    std::fs::rename(half, path)
}

/// `commitscape gather`: writes a repository's Gathered Sections as one JSON object, and says on stderr whether GitHub answered.
pub fn run(args: GatherArgs) -> anyhow::Result<()> {
    let repo = GixRepo::open(&args.repo)?;
    let client = GitHubClient::from_env();
    let before: Option<Value> = args
        .before
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok());
    let options = CacheOptions {
        root: args.cache_dir.or_else(default_cache_root),
        key: args.cache_key,
    };
    let g = gathered(
        &repo,
        None,
        client.as_ref(),
        before.as_ref(),
        &options,
        args.early.as_deref(),
    );
    std::fs::write(&args.out, serde_json::to_vec(&g.answers)?)?;
    let why = match &g.github {
        GitHubAsked::Read => String::new(),
        GitHubAsked::NotAsked(why) | GitHubAsked::Failed(why) => format!(": {why}"),
    };
    eprintln!("github: {}{why}", g.github.word());
    println!("wrote {}", args.out.display());
    Ok(())
}
