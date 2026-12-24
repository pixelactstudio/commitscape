use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub use commitscape_core::is_prerelease;
use commitscape_core::parse_iso8601;
use flate2::read::GzDecoder;
use serde::Deserialize;
use serde_json::Value;

use crate::manifests::Ecosystem;
use crate::osv::{self, advisory_from, batch_body, batch_ids, Advisory, Query};
use crate::Remote;

pub const AT_ONCE: usize = 8;
const ASK_AGAIN_AFTER: [Duration; 3] = [
    Duration::from_secs(2),
    Duration::from_secs(10),
    Duration::from_secs(30),
];
const ASK_AGAIN_WITHIN: Duration = Duration::from_secs(600);
const BODY_LIMIT: u64 = 64 * 1024 * 1024;
const NPM_LIMIT: u64 = 1024 * 1024 * 1024;
const INACTIVE: &str = "Development Status :: 7 - Inactive";

static CRATES_IO: Throttle = Throttle::new(Duration::from_secs(1));

static RUBYGEMS: Throttle = Throttle::new(Duration::from_millis(150));

#[derive(Debug)]
pub struct Throttle {
    gap: Duration,
    next: Mutex<Option<Instant>>,
}

impl Throttle {
    /// A throttle that lets one request through every `gap`, whichever thread asks.
    pub const fn new(gap: Duration) -> Throttle {
        Throttle {
            gap,
            next: Mutex::new(None),
        }
    }

    /// Takes the next free turn at or after `now` and says how long to wait for it.
    pub fn reserve(&self, now: Instant) -> Duration {
        let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
        let at = next.map_or(now, |n| n.max(now));
        *next = Some(at + self.gap);
        at - now
    }

    fn wait(&self) {
        let wait = self.reserve(Instant::now());
        if !wait.is_zero() {
            std::thread::sleep(wait);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Package {
    pub latest: Option<String>,
    pub latest_at: Option<i64>,
    pub deprecated: bool,
    pub deprecation: Option<String>,
    pub licence: Option<String>,
    pub downloads: Option<u64>,
    pub downloads_days: Option<u32>,
    pub versions: Vec<Published>,
    pub repo: Option<Remote>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Published {
    pub version: String,
    pub at: Option<i64>,
}

/// The newest stable version of those published, by version number; None when every one is a pre-release.
pub fn newest_stable(versions: &[Published]) -> Option<&Published> {
    versions
        .iter()
        .filter(|v| !is_prerelease(&v.version))
        .max_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version))
}

fn licence_of(value: &Value) -> Option<String> {
    match value {
        Value::String(s) => Some(s.trim().to_string()).filter(|s| !s.is_empty()),
        Value::Object(_) => text(value, "/type"),
        Value::Array(items) => {
            let names: Vec<String> = items.iter().filter_map(licence_of).collect();
            (!names.is_empty()).then(|| names.join(" OR "))
        }
        _ => None,
    }
}

#[derive(Debug, thiserror::Error)]
pub enum RegistryError {
    #[error("{0} is not on its registry")]
    NotFound(String),
    #[error("the registry answered {0}")]
    Status(u16),
    #[error("the registry could not be reached: {0}")]
    Failed(String),
    #[error("the registry's answer could not be read: {0}")]
    Unreadable(String),
}

impl RegistryError {
    /// Whether the same question may be answered a moment later: the registry could not be reached, was busy or asked to slow down.
    pub fn passing(&self) -> bool {
        match self {
            RegistryError::Failed(_) => true,
            RegistryError::Status(status) => matches!(status, 408 | 425 | 429 | 500..=599),
            RegistryError::NotFound(_) | RegistryError::Unreadable(_) => false,
        }
    }
}

type Answer<T> = Result<T, RegistryError>;

fn ask_once<T: Send>(
    left: &[usize],
    ask: &(impl Fn(usize) -> Answer<T> + Sync),
) -> Vec<(usize, Answer<T>)> {
    let next = AtomicUsize::new(0);
    let mut answers = Vec::with_capacity(left.len());
    std::thread::scope(|scope| {
        let workers: Vec<_> = (0..AT_ONCE.min(left.len()))
            .map(|_| {
                scope.spawn(|| {
                    let mut done = Vec::new();
                    while let Some(&i) = left.get(next.fetch_add(1, Ordering::Relaxed)) {
                        done.push((i, ask(i)));
                    }
                    done
                })
            })
            .collect();
        for worker in workers {
            answers.extend(worker.join().unwrap_or_default());
        }
    });
    answers
}

/// Asks `count` questions at most eight at a time, then after each wait asks again those whose failure may pass, so that one bad moment does not lose them all; the answers are in the order of the questions.
pub fn ask_each<T: Send>(
    count: usize,
    waits: &[Duration],
    ask: impl Fn(usize) -> Answer<T> + Sync,
) -> Vec<Answer<T>> {
    let started = Instant::now();
    let mut answers: Vec<Answer<T>> = (0..count)
        .map(|_| Err(RegistryError::Failed("not asked".to_string())))
        .collect();
    let mut left: Vec<usize> = (0..count).collect();
    let mut waits = waits.iter();
    loop {
        for (i, answer) in ask_once(&left, &ask) {
            if let Some(slot) = answers.get_mut(i) {
                *slot = answer;
            }
        }
        left.retain(|&i| matches!(answers.get(i), Some(Err(e)) if e.passing()));
        match waits.next() {
            Some(wait) if !left.is_empty() && started.elapsed() < ASK_AGAIN_WITHIN => {
                std::thread::sleep(*wait);
            }
            _ => return answers,
        }
    }
}

/// A unix time from an ISO 8601 date and time with any fraction of a second and a `Z` or `±HH:MM` offset.
pub fn instant(text: &str) -> Option<i64> {
    let text = text.trim();
    let base = parse_iso8601(&format!("{}Z", text.get(..19)?))?;
    let rest = text.get(19..)?;
    let rest = rest
        .strip_prefix('.')
        .map_or(rest, |r| r.trim_start_matches(|c: char| c.is_ascii_digit()));
    match rest {
        "" | "Z" => Some(base),
        _ => {
            let sign = match rest.get(..1)? {
                "+" => 1,
                "-" => -1,
                _ => return None,
            };
            let hours: i64 = rest.get(1..3)?.parse().ok()?;
            let minutes: i64 = rest.get(4..6)?.parse().ok()?;
            Some(base - sign * (hours * 3600 + minutes * 60))
        }
    }
}

/// The GitHub repository a registry's repository or homepage URL points at, cut to owner and name; None for any other host.
pub fn github_of(url: &str) -> Option<Remote> {
    let url = url.trim();
    let url = url.strip_prefix("git+").unwrap_or(url);
    let url = url.split(['#', '?']).next()?;
    if let Some(short) = url.strip_prefix("github:") {
        return Remote::parse(&format!("https://github.com/{short}"));
    }
    if !url.contains(':') && url.matches('/').count() == 1 {
        return Remote::parse(&format!("https://github.com/{url}"));
    }
    let after_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);
    let after_user = after_scheme
        .split_once('@')
        .filter(|(user, _)| !user.contains('/'))
        .map_or(after_scheme, |(_, rest)| rest);
    let cut = after_user.find([':', '/'])?;
    let host = after_user.get(..cut)?;
    if !matches!(
        host.to_ascii_lowercase().as_str(),
        "github.com" | "www.github.com"
    ) {
        return None;
    }
    let path = after_user.get(cut + 1..)?;
    let path = match path.split_once('/') {
        Some((port, rest))
            if after_user.get(cut..=cut) == Some(":")
                && !port.is_empty()
                && port.chars().all(|c| c.is_ascii_digit()) =>
        {
            rest
        }
        _ => path,
    };
    let path = path.trim_start_matches('/');
    let mut parts = path.split('/');
    let (owner, name) = (parts.next()?, parts.next()?);
    if NOT_OWNERS.contains(&owner.to_ascii_lowercase().as_str()) {
        return None;
    }
    Remote::parse(&format!("https://github.com/{owner}/{name}"))
}

const NOT_OWNERS: [&str; 9] = [
    "sponsors",
    "orgs",
    "users",
    "apps",
    "marketplace",
    "topics",
    "features",
    "settings",
    "advisories",
];

fn json(body: &[u8]) -> Result<Value, RegistryError> {
    serde_json::from_slice(body).map_err(|e| RegistryError::Unreadable(e.to_string()))
}

fn text(value: &Value, pointer: &str) -> Option<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

#[derive(Deserialize)]
struct Packument {
    #[serde(rename = "dist-tags", default)]
    dist_tags: HashMap<String, Value>,
    #[serde(default)]
    time: HashMap<String, Value>,
    #[serde(default)]
    versions: HashMap<String, NpmVersion>,
    repository: Option<Value>,
    license: Option<Value>,
}

#[derive(Deserialize)]
struct NpmVersion {
    deprecated: Option<Value>,
    repository: Option<Value>,
    license: Option<Value>,
}

fn npm_repository(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::to_string)
        .or_else(|| text(value, "/url"))
}

/// What npm says about a package, from its packument: the `latest` tag, when that version was published, whether it is deprecated, and its repository.
pub fn npm_from(packument: &[u8]) -> Result<Package, RegistryError> {
    npm_read(packument)
}

fn npm_read(packument: impl Read) -> Result<Package, RegistryError> {
    let doc: Packument = serde_json::from_reader(std::io::BufReader::new(packument))
        .map_err(|e| RegistryError::Unreadable(e.to_string()))?;
    let latest = doc
        .dist_tags
        .get("latest")
        .and_then(Value::as_str)
        .map(str::to_string);
    let version = latest.as_ref().and_then(|v| doc.versions.get(v));
    let repository = version
        .and_then(|v| v.repository.as_ref())
        .or(doc.repository.as_ref())
        .and_then(npm_repository);
    let deprecation = version
        .and_then(|v| v.deprecated.as_ref())
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let mut versions: Vec<Published> = doc
        .versions
        .keys()
        .map(|v| Published {
            version: v.clone(),
            at: doc.time.get(v).and_then(Value::as_str).and_then(instant),
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    Ok(Package {
        latest_at: latest
            .as_ref()
            .and_then(|v| doc.time.get(v))
            .and_then(Value::as_str)
            .and_then(instant),
        deprecated: deprecation.is_some(),
        deprecation,
        licence: version
            .and_then(|v| v.license.as_ref())
            .or(doc.license.as_ref())
            .and_then(licence_of),
        downloads: None,
        downloads_days: None,
        versions,
        repo: repository.as_deref().and_then(github_of),
        latest,
    })
}

/// What crates.io says about a crate, from `/api/v1/crates/<name>`.
pub fn crates_from(body: &[u8]) -> Result<Package, RegistryError> {
    let answer = json(body)?;
    let krate = answer
        .get("crate")
        .ok_or_else(|| RegistryError::Unreadable("no crate in the answer".to_string()))?;
    let latest = text(krate, "/max_stable_version").or_else(|| text(krate, "/max_version"));
    let listed: Vec<&Value> = answer
        .get("versions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .collect();
    let of_latest = latest.as_ref().and_then(|v| {
        listed
            .iter()
            .find(|x| x.get("num").and_then(Value::as_str) == Some(v.as_str()))
    });
    let published = of_latest.and_then(|x| text(x, "/created_at"));
    let mut versions: Vec<Published> = listed
        .iter()
        .filter(|x| x.get("yanked").and_then(Value::as_bool) != Some(true))
        .filter_map(|x| {
            Some(Published {
                version: text(x, "/num")?,
                at: text(x, "/created_at").as_deref().and_then(instant),
            })
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    Ok(Package {
        latest,
        latest_at: published
            .or_else(|| text(krate, "/updated_at"))
            .as_deref()
            .and_then(instant),
        deprecated: false,
        deprecation: None,
        licence: of_latest.and_then(|x| text(x, "/license")),
        downloads: krate.get("recent_downloads").and_then(Value::as_u64),
        downloads_days: Some(90),
        versions,
        repo: text(krate, "/repository").as_deref().and_then(github_of),
    })
}

/// Whether a `go.mod` file marks its module deprecated with a `// Deprecated:` comment.
pub fn go_deprecated(module_file: &str) -> bool {
    go_deprecation(module_file).is_some()
}

/// The message of a `// Deprecated:` comment on a `go.mod` file's module line or above it.
pub fn go_deprecation(module_file: &str) -> Option<String> {
    module_file
        .lines()
        .take_while(|line| !line.trim_start().starts_with("go "))
        .find_map(|line| {
            let (_, comment) = line.split_once("//")?;
            let message = comment.trim_start().strip_prefix("Deprecated:")?;
            Some(message.trim().to_string())
        })
}

/// The versions a Go module proxy's `@v/list` names, without dates.
pub fn go_versions(list: &str) -> Vec<Published> {
    let mut versions: Vec<Published> = list
        .lines()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| Published {
            version: v.to_string(),
            at: None,
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    versions
}

/// What the Go module proxy says about a module, from its `@latest` answer and, when read, that version's `go.mod`.
pub fn go_from(
    module: &str,
    latest: &[u8],
    module_file: Option<&[u8]>,
) -> Result<Package, RegistryError> {
    let answer = json(latest)?;
    let repo = text(&answer, "/Origin/URL")
        .as_deref()
        .and_then(github_of)
        .or_else(|| {
            module
                .starts_with("github.com/")
                .then(|| github_of(module))
                .flatten()
        });
    let deprecation = module_file
        .map(String::from_utf8_lossy)
        .and_then(|m| go_deprecation(&m));
    Ok(Package {
        latest: text(&answer, "/Version"),
        latest_at: text(&answer, "/Time").as_deref().and_then(instant),
        deprecated: deprecation.is_some(),
        deprecation: deprecation.filter(|m| !m.is_empty()),
        licence: None,
        downloads: None,
        downloads_days: None,
        versions: Vec::new(),
        repo,
    })
}

const PYPI_SOURCES: [&str; 7] = [
    "source",
    "source code",
    "repository",
    "code",
    "github",
    "homepage",
    "home",
];

/// What PyPI says about a project, from `/pypi/<name>/json`; the Inactive classifier counts as deprecated.
pub fn pypi_from(body: &[u8]) -> Result<Package, RegistryError> {
    let answer = json(body)?;
    let info = answer
        .get("info")
        .ok_or_else(|| RegistryError::Unreadable("no info in the answer".to_string()))?;
    let uploaded = answer
        .get("urls")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|f| {
            text(f, "/upload_time_iso_8601")
                .as_deref()
                .and_then(instant)
        })
        .min();
    let urls: Vec<(String, String)> = info
        .get("project_urls")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(k, v)| Some((k.to_ascii_lowercase(), v.as_str()?.to_string())))
        .collect();
    let preferred = PYPI_SOURCES.iter().flat_map(|key| {
        urls.iter()
            .filter(move |(k, _)| k == key)
            .map(|(_, v)| v.clone())
    });
    let repo = preferred
        .chain(urls.iter().map(|(_, v)| v.clone()))
        .chain(text(info, "/home_page"))
        .find_map(|url| github_of(&url));
    let classifiers: Vec<&str> = info
        .get("classifiers")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let licence = text(info, "/license_expression")
        .or_else(|| text(info, "/license").filter(|l| l.len() <= 64 && !l.contains('\n')))
        .or_else(|| {
            classifiers
                .iter()
                .filter_map(|c| c.strip_prefix("License :: "))
                .filter_map(|c| c.rsplit(" :: ").next())
                .find(|c| *c != "OSI Approved")
                .map(str::to_string)
        });
    let mut versions: Vec<Published> = answer
        .get("releases")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(version, files)| {
            let files = files.as_array()?;
            let kept: Vec<&Value> = files
                .iter()
                .filter(|f| f.get("yanked").and_then(Value::as_bool) != Some(true))
                .collect();
            if kept.is_empty() {
                return None;
            }
            Some(Published {
                version: version.clone(),
                at: kept
                    .iter()
                    .filter_map(|f| {
                        text(f, "/upload_time_iso_8601")
                            .as_deref()
                            .and_then(instant)
                    })
                    .min(),
            })
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    Ok(Package {
        latest: text(info, "/version"),
        latest_at: uploaded,
        deprecated: classifiers.contains(&INACTIVE),
        deprecation: None,
        licence,
        downloads: None,
        downloads_days: None,
        versions,
        repo,
    })
}

/// What RubyGems says about a gem, from `/api/v1/gems/<name>.json` and `/api/v1/versions/<name>.json`.
pub fn rubygems_from(gem: &[u8], versions: &[u8]) -> Result<Package, RegistryError> {
    let gem = json(gem)?;
    let listed = json(versions)?;
    let latest = text(&gem, "/version");
    let mut published: Vec<Published> = listed
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| {
            Some(Published {
                version: text(v, "/number")?,
                at: text(v, "/created_at").as_deref().and_then(instant),
            })
        })
        .collect();
    published.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    published.dedup_by(|a, b| a.version == b.version);
    let repo = ["/source_code_uri", "/homepage_uri", "/bug_tracker_uri"]
        .iter()
        .filter_map(|p| text(&gem, p))
        .find_map(|url| github_of(&url));
    Ok(Package {
        latest_at: latest
            .as_ref()
            .and_then(|l| published.iter().find(|p| &p.version == l))
            .and_then(|p| p.at),
        latest,
        deprecated: false,
        deprecation: None,
        licence: gem.get("licenses").and_then(licence_of),
        downloads: None,
        downloads_days: None,
        versions: published,
        repo,
    })
}

fn composer_dev(version: &str) -> bool {
    version.starts_with("dev-") || version.ends_with("-dev")
}

/// What Packagist says about a package, from `/packages/<vendor>/<name>.json`; an abandoned package counts as deprecated.
pub fn packagist_from(body: &[u8]) -> Result<Package, RegistryError> {
    let answer = json(body)?;
    let package = answer
        .get("package")
        .ok_or_else(|| RegistryError::Unreadable("no package in the answer".to_string()))?;
    let entries: Vec<(&String, &Value)> = package
        .get("versions")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(v, _)| !composer_dev(v))
        .collect();
    let mut versions: Vec<Published> = entries
        .iter()
        .map(|(v, entry)| Published {
            version: v.trim_start_matches('v').to_string(),
            at: text(entry, "/time").as_deref().and_then(instant),
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    let newest = newest_stable(&versions).cloned();
    let entry = newest.as_ref().and_then(|n| {
        entries
            .iter()
            .find(|(v, _)| v.trim_start_matches('v') == n.version)
            .map(|(_, e)| *e)
    });
    let deprecation = match package.get("abandoned") {
        Some(Value::String(instead)) if !instead.is_empty() => {
            Some(format!("Abandoned; use {instead} instead"))
        }
        Some(Value::Bool(true)) | Some(Value::String(_)) => Some("Abandoned".to_string()),
        _ => None,
    };
    let repo = text(package, "/repository")
        .or_else(|| entry.and_then(|e| text(e, "/source/url")))
        .as_deref()
        .and_then(github_of);
    Ok(Package {
        latest: newest.as_ref().map(|n| n.version.clone()),
        latest_at: newest.and_then(|n| n.at),
        deprecated: deprecation.is_some(),
        deprecation,
        licence: entry.and_then(|e| e.get("license")).and_then(licence_of),
        downloads: package
            .pointer("/downloads/monthly")
            .and_then(Value::as_u64),
        downloads_days: Some(30),
        versions,
        repo,
    })
}

fn nuget_entries(page: &Value) -> Vec<&Value> {
    page.get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|item| item.get("catalogEntry"))
        .collect()
}

/// What NuGet says about a package, from its registration index and the pages the index does not hold inline; unlisted versions are left out.
pub fn nuget_from(index: &[u8], pages: &[Vec<u8>]) -> Result<Package, RegistryError> {
    let index = json(index)?;
    let fetched: Vec<Value> = pages.iter().filter_map(|p| json(p).ok()).collect();
    let mut entries: Vec<&Value> = index
        .get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(nuget_entries)
        .collect();
    entries.extend(fetched.iter().flat_map(nuget_entries));
    let listed: Vec<&Value> = entries
        .into_iter()
        .filter(|e| e.get("listed").and_then(Value::as_bool) != Some(false))
        .filter(|e| !text(e, "/published").is_some_and(|p| p.starts_with("1900")))
        .collect();
    let mut versions: Vec<Published> = listed
        .iter()
        .filter_map(|e| {
            Some(Published {
                version: text(e, "/version")?,
                at: text(e, "/published").as_deref().and_then(instant),
            })
        })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    versions.dedup_by(|a, b| a.version == b.version);
    let newest = newest_stable(&versions).cloned();
    let entry = newest.as_ref().and_then(|n| {
        listed
            .iter()
            .find(|e| text(e, "/version").as_deref() == Some(n.version.as_str()))
    });
    let deprecation = entry.and_then(|e| e.get("deprecation")).map(|d| {
        text(d, "/message").unwrap_or_else(|| {
            let reasons: Vec<&str> = d
                .get("reasons")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            reasons.join(", ")
        })
    });
    Ok(Package {
        latest: newest.as_ref().map(|n| n.version.clone()),
        latest_at: newest.and_then(|n| n.at),
        deprecated: deprecation.is_some(),
        deprecation: deprecation.filter(|d| !d.is_empty()),
        licence: entry.and_then(|e| text(e, "/licenseExpression")),
        downloads: None,
        downloads_days: None,
        versions,
        repo: entry
            .and_then(|e| text(e, "/projectUrl"))
            .as_deref()
            .and_then(github_of),
    })
}

fn xml_values(text: &str, tag: &str) -> Vec<String> {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find(&open) {
        let Some(inner) = rest.get(start + open.len()..) else {
            break;
        };
        let Some(end) = inner.find(&close) else {
            break;
        };
        found.push(inner.get(..end).unwrap_or_default().trim().to_string());
        rest = inner.get(end + close.len()..).unwrap_or_default();
    }
    found
}

fn maven_time(stamp: &str) -> Option<i64> {
    let s = stamp.trim();
    if s.len() != 14 || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    instant(&format!(
        "{}-{}-{}T{}:{}:{}Z",
        s.get(..4)?,
        s.get(4..6)?,
        s.get(6..8)?,
        s.get(8..10)?,
        s.get(10..12)?,
        s.get(12..14)?
    ))
}

/// What Maven Central says about an artifact, from its `maven-metadata.xml` and, when read, the newest release's POM; the date is when the metadata last changed.
pub fn maven_from(metadata: &[u8], pom: Option<&[u8]>) -> Result<Package, RegistryError> {
    let meta = String::from_utf8_lossy(metadata);
    if !meta.contains("<metadata") {
        return Err(RegistryError::Unreadable(
            "no metadata in the answer".to_string(),
        ));
    }
    let mut versions: Vec<Published> = xml_values(&meta, "version")
        .into_iter()
        .filter(|v| !v.is_empty())
        .map(|version| Published { version, at: None })
        .collect();
    versions.sort_by(|a, b| crate::manifests::compare_versions(&a.version, &b.version));
    versions.dedup_by(|a, b| a.version == b.version);
    let latest = xml_values(&meta, "release")
        .into_iter()
        .next()
        .filter(|r| !is_prerelease(r))
        .or_else(|| newest_stable(&versions).map(|v| v.version.clone()));
    let pom = pom.map(String::from_utf8_lossy);
    let licence = pom.as_deref().and_then(|p| {
        let names: Vec<String> = xml_values(p, "license")
            .iter()
            .flat_map(|l| xml_values(l, "name"))
            .collect();
        (!names.is_empty()).then(|| names.join(" OR "))
    });
    let repo = pom.as_deref().and_then(|p| {
        xml_values(p, "scm")
            .iter()
            .flat_map(|scm| {
                xml_values(scm, "url")
                    .into_iter()
                    .chain(xml_values(scm, "connection"))
            })
            .chain(xml_values(p, "url"))
            .find_map(|url| github_of(url.trim_start_matches("scm:git:")))
    });
    Ok(Package {
        latest_at: xml_values(&meta, "lastUpdated")
            .first()
            .and_then(|s| maven_time(s)),
        latest,
        deprecated: false,
        deprecation: None,
        licence,
        downloads: None,
        downloads_days: None,
        versions,
        repo,
    })
}

/// How many times npm says a package was downloaded in the last week, from `api.npmjs.org/downloads/point/last-week/<name>`.
pub fn npm_downloads(body: &[u8]) -> Option<u64> {
    json(body).ok()?.get("downloads")?.as_u64()
}

fn go_escape(module: &str) -> String {
    module
        .chars()
        .flat_map(|c| {
            if c.is_ascii_uppercase() {
                vec!['!', c.to_ascii_lowercase()]
            } else {
                vec![c]
            }
        })
        .collect()
}

pub struct Registries {
    agent: ureq::Agent,
}

impl std::fmt::Debug for Registries {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Registries")
    }
}

impl Default for Registries {
    fn default() -> Self {
        Registries::new()
    }
}

impl Registries {
    /// A client for npm, crates.io, the Go module proxy and PyPI, with no token.
    pub fn new() -> Registries {
        Registries {
            agent: ureq::Agent::config_builder()
                .http_status_as_error(false)
                .timeout_global(Some(Duration::from_secs(30)))
                .user_agent("commitscape")
                .build()
                .into(),
        }
    }

    /// One JSON document from a public service that needs no token, such as OpenSSF Scorecard or deps.dev; `name` says what was asked, for a 404.
    pub fn json(&self, name: &str, url: &str) -> Result<Vec<u8>, RegistryError> {
        self.get(name, url, Some("application/json"))
    }

    fn get(&self, name: &str, url: &str, accept: Option<&str>) -> Result<Vec<u8>, RegistryError> {
        let (body, gzipped) = self.fetch(name, url, accept)?;
        if !gzipped {
            return Ok(body);
        }
        let mut out = Vec::new();
        GzDecoder::new(body.as_slice())
            .take(BODY_LIMIT)
            .read_to_end(&mut out)
            .map_err(|e| RegistryError::Unreadable(e.to_string()))?;
        Ok(out)
    }

    fn if_any(&self, name: &str, url: &str) -> Result<Option<Vec<u8>>, RegistryError> {
        match self.get(name, url, None) {
            Ok(body) => Ok(Some(body)),
            Err(RegistryError::NotFound(_)) => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn fetch(
        &self,
        name: &str,
        url: &str,
        accept: Option<&str>,
    ) -> Result<(Vec<u8>, bool), RegistryError> {
        let mut request = self.agent.get(url).header("accept-encoding", "gzip");
        if let Some(accept) = accept {
            request = request.header("accept", accept);
        }
        let mut response = request
            .call()
            .map_err(|e| RegistryError::Failed(e.to_string()))?;
        let gzipped = response
            .headers()
            .get("content-encoding")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.eq_ignore_ascii_case("gzip"));
        match response.status().as_u16() {
            200 => response
                .body_mut()
                .with_config()
                .limit(BODY_LIMIT)
                .read_to_vec()
                .map(|body| (body, gzipped))
                .map_err(|e| RegistryError::Failed(e.to_string())),
            404 | 410 => Err(RegistryError::NotFound(name.to_string())),
            status => Err(RegistryError::Status(status)),
        }
    }

    /// Asks a package's registry for its versions and their dates, its latest version, licence, downloads, whether it is deprecated, and its GitHub repository; `version` is the one in use, whose date the Go proxy is asked for. GitHub Actions have no registry.
    pub fn package(
        &self,
        ecosystem: Ecosystem,
        name: &str,
        version: Option<&str>,
    ) -> Result<Package, RegistryError> {
        match ecosystem {
            Ecosystem::Npm => {
                let path = name.replacen('/', "%2F", 1);
                let (body, gzipped) =
                    self.fetch(name, &format!("https://registry.npmjs.org/{path}"), None)?;
                let mut package = if gzipped {
                    npm_read(GzDecoder::new(body.as_slice()).take(NPM_LIMIT))
                } else {
                    npm_read(body.as_slice())
                }?;
                package.downloads = self
                    .get(
                        name,
                        &format!("https://api.npmjs.org/downloads/point/last-week/{name}"),
                        None,
                    )
                    .ok()
                    .and_then(|b| npm_downloads(&b));
                package.downloads_days = package.downloads.map(|_| 7);
                Ok(package)
            }
            Ecosystem::Cargo => {
                CRATES_IO.wait();
                crates_from(&self.get(
                    name,
                    &format!("https://crates.io/api/v1/crates/{name}"),
                    None,
                )?)
            }
            Ecosystem::Go => {
                let module = go_escape(name);
                let latest = self.get(
                    name,
                    &format!("https://proxy.golang.org/{module}/@latest"),
                    None,
                )?;
                let newest = text(&json(&latest)?, "/Version");
                let module_file = match newest {
                    Some(v) => self.if_any(
                        name,
                        &format!("https://proxy.golang.org/{module}/@v/{}.mod", go_escape(&v)),
                    )?,
                    None => None,
                };
                let mut package = go_from(name, &latest, module_file.as_deref())?;
                if let Ok(list) = self.get(
                    name,
                    &format!("https://proxy.golang.org/{module}/@v/list"),
                    None,
                ) {
                    package.versions = go_versions(&String::from_utf8_lossy(&list));
                }
                let dated = [version, package.latest.as_deref()];
                for v in dated.into_iter().flatten() {
                    let at = self
                        .get(
                            name,
                            &format!("https://proxy.golang.org/{module}/@v/{}.info", go_escape(v)),
                            None,
                        )
                        .ok()
                        .and_then(|b| json(&b).ok())
                        .and_then(|info| text(&info, "/Time"))
                        .as_deref()
                        .and_then(instant);
                    match package.versions.iter_mut().find(|p| p.version == v) {
                        Some(p) => p.at = at,
                        None => package.versions.push(Published {
                            version: v.to_string(),
                            at,
                        }),
                    }
                }
                Ok(package)
            }
            Ecosystem::Python => {
                pypi_from(&self.get(name, &format!("https://pypi.org/pypi/{name}/json"), None)?)
            }
            Ecosystem::RubyGems => {
                RUBYGEMS.wait();
                let gem = self.get(
                    name,
                    &format!("https://rubygems.org/api/v1/gems/{name}.json"),
                    None,
                )?;
                RUBYGEMS.wait();
                let versions = self.get(
                    name,
                    &format!("https://rubygems.org/api/v1/versions/{name}.json"),
                    None,
                )?;
                rubygems_from(&gem, &versions)
            }
            Ecosystem::Composer => packagist_from(&self.get(
                name,
                &format!("https://packagist.org/packages/{name}.json"),
                None,
            )?),
            Ecosystem::NuGet => {
                let id = name.to_ascii_lowercase();
                let index = self.get(
                    name,
                    &format!("https://api.nuget.org/v3/registration5-gz-semver2/{id}/index.json"),
                    None,
                )?;
                let pages: Vec<Vec<u8>> = json(&index)?
                    .get("items")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter(|page| page.get("items").is_none())
                    .filter_map(|page| text(page, "/@id"))
                    .map(|url| self.get(name, &url, None))
                    .collect::<Result<_, _>>()?;
                nuget_from(&index, &pages)
            }
            Ecosystem::Maven => {
                let (group, artifact) = name
                    .split_once(':')
                    .ok_or_else(|| RegistryError::NotFound(name.to_string()))?;
                let base = format!(
                    "https://repo1.maven.org/maven2/{}/{artifact}",
                    group.replace('.', "/")
                );
                let metadata = self.get(name, &format!("{base}/maven-metadata.xml"), None)?;
                let first = maven_from(&metadata, None)?;
                let pom = match &first.latest {
                    Some(v) => self.if_any(name, &format!("{base}/{v}/{artifact}-{v}.pom"))?,
                    None => None,
                };
                maven_from(&metadata, pom.as_deref())
            }
            Ecosystem::Actions => Err(RegistryError::NotFound(name.to_string())),
        }
    }

    fn post(&self, url: &str, body: &str) -> Result<Vec<u8>, RegistryError> {
        let mut response = self
            .agent
            .post(url)
            .header("content-type", "application/json")
            .send(body)
            .map_err(|e| RegistryError::Failed(e.to_string()))?;
        match response.status().as_u16() {
            200 => response
                .body_mut()
                .with_config()
                .limit(BODY_LIMIT)
                .read_to_vec()
                .map_err(|e| RegistryError::Failed(e.to_string())),
            status => Err(RegistryError::Status(status)),
        }
    }

    /// Asks OSV which advisories affect each package at its version, a thousand in a request, sending only ecosystems, names and versions; then reads each advisory once, at most eight at a time. An advisory OSV does not describe keeps only its id.
    pub fn advisories(&self, queries: &[Query]) -> Result<Vec<Vec<Advisory>>, RegistryError> {
        let mut ids: Vec<Vec<String>> = Vec::with_capacity(queries.len());
        let chunks: Vec<&[Query]> = queries.chunks(osv::BATCH).collect();
        for answer in ask_each(chunks.len(), &ASK_AGAIN_AFTER, |i| {
            let chunk = chunks.get(i).copied().unwrap_or_default();
            let body = batch_body(chunk).to_string();
            let answer = self.post("https://api.osv.dev/v1/querybatch", &body)?;
            batch_ids(&answer, chunk.len())
        }) {
            ids.extend(answer?);
        }
        let unique: Vec<String> = ids
            .iter()
            .flatten()
            .cloned()
            .collect::<std::collections::BTreeSet<String>>()
            .into_iter()
            .collect();
        let found: HashMap<String, Advisory> =
            ask_each(unique.len(), &ASK_AGAIN_AFTER, |i| {
                let id = unique.get(i).map_or("", String::as_str);
                self.get(id, &format!("https://api.osv.dev/v1/vulns/{id}"), None)
                    .and_then(|b| advisory_from(&b))
            })
            .into_iter()
            .flatten()
            .map(|advisory| (advisory.id.clone(), advisory))
            .collect();
        Ok(ids
            .into_iter()
            .map(|list| {
                list.into_iter()
                    .map(|id| {
                        found.get(&id).cloned().unwrap_or(Advisory {
                            id,
                            aliases: Vec::new(),
                            summary: None,
                            severity: None,
                            score: None,
                            published: None,
                            affected: Vec::new(),
                        })
                    })
                    .collect()
            })
            .collect())
    }

    /// Asks about many packages, each with the version in use, at most eight at a time and crates.io at most once a second, asking again those a registry was too busy for or could not be reached about, and answers in the order they were asked.
    pub fn packages(
        &self,
        asked: &[(Ecosystem, String, Option<String>)],
    ) -> Vec<Result<Package, RegistryError>> {
        ask_each(asked.len(), &ASK_AGAIN_AFTER, |i| match asked.get(i) {
            Some((ecosystem, name, version)) => {
                self.package(*ecosystem, name, version.as_deref())
            }
            None => Err(RegistryError::NotFound(String::new())),
        })
    }
}
