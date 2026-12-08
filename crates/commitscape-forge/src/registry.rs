use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use commitscape_core::parse_iso8601;
use flate2::read::GzDecoder;
use serde::Deserialize;
use serde_json::Value;

use crate::manifests::Ecosystem;
use crate::Remote;

pub const AT_ONCE: usize = 8;
const BODY_LIMIT: u64 = 64 * 1024 * 1024;
const NPM_LIMIT: u64 = 1024 * 1024 * 1024;
const INACTIVE: &str = "Development Status :: 7 - Inactive";

static CRATES_IO: Throttle = Throttle::new(Duration::from_secs(1));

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
    pub repo: Option<Remote>,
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
}

#[derive(Deserialize)]
struct NpmVersion {
    deprecated: Option<Value>,
    repository: Option<Value>,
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
    Ok(Package {
        latest_at: latest
            .as_ref()
            .and_then(|v| doc.time.get(v))
            .and_then(Value::as_str)
            .and_then(instant),
        deprecated: version
            .and_then(|v| v.deprecated.as_ref())
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty()),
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
    let published = latest.as_ref().and_then(|v| {
        answer
            .get("versions")?
            .as_array()?
            .iter()
            .find(|x| x.get("num").and_then(Value::as_str) == Some(v.as_str()))
            .and_then(|x| text(x, "/created_at"))
    });
    Ok(Package {
        latest,
        latest_at: published
            .or_else(|| text(krate, "/updated_at"))
            .as_deref()
            .and_then(instant),
        deprecated: false,
        repo: text(krate, "/repository").as_deref().and_then(github_of),
    })
}

/// Whether a `go.mod` file marks its module deprecated with a `// Deprecated:` comment.
pub fn go_deprecated(module_file: &str) -> bool {
    module_file
        .lines()
        .take_while(|line| !line.trim_start().starts_with("go "))
        .any(|line| {
            line.split_once("//")
                .is_some_and(|(_, c)| c.trim_start().starts_with("Deprecated:"))
        })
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
    Ok(Package {
        latest: text(&answer, "/Version"),
        latest_at: text(&answer, "/Time").as_deref().and_then(instant),
        deprecated: module_file
            .map(String::from_utf8_lossy)
            .is_some_and(|m| go_deprecated(&m)),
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
    Ok(Package {
        latest: text(info, "/version"),
        latest_at: uploaded,
        deprecated: info
            .get("classifiers")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .any(|c| c.as_str() == Some(INACTIVE)),
        repo,
    })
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

    /// Asks a package's registry for its latest version and date, whether it is deprecated, and its GitHub repository.
    pub fn package(&self, ecosystem: Ecosystem, name: &str) -> Result<Package, RegistryError> {
        match ecosystem {
            Ecosystem::Npm => {
                let path = name.replacen('/', "%2F", 1);
                let (body, gzipped) =
                    self.fetch(name, &format!("https://registry.npmjs.org/{path}"), None)?;
                if gzipped {
                    npm_read(GzDecoder::new(body.as_slice()).take(NPM_LIMIT))
                } else {
                    npm_read(body.as_slice())
                }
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
                let version = text(&json(&latest)?, "/Version");
                let module_file = version.and_then(|v| {
                    self.get(
                        name,
                        &format!("https://proxy.golang.org/{module}/@v/{}.mod", go_escape(&v)),
                        None,
                    )
                    .ok()
                });
                go_from(name, &latest, module_file.as_deref())
            }
            Ecosystem::Python => {
                pypi_from(&self.get(name, &format!("https://pypi.org/pypi/{name}/json"), None)?)
            }
        }
    }

    /// Asks about many packages, at most eight at a time and crates.io at most once a second, and answers in the order they were asked.
    pub fn packages(&self, asked: &[(Ecosystem, String)]) -> Vec<Result<Package, RegistryError>> {
        let next = AtomicUsize::new(0);
        let mut answers: Vec<Option<Result<Package, RegistryError>>> =
            asked.iter().map(|_| None).collect();
        std::thread::scope(|scope| {
            let workers: Vec<_> = (0..AT_ONCE.min(asked.len()))
                .map(|_| {
                    scope.spawn(|| {
                        let mut done = Vec::new();
                        loop {
                            let i = next.fetch_add(1, Ordering::Relaxed);
                            let Some((ecosystem, name)) = asked.get(i) else {
                                break;
                            };
                            done.push((i, self.package(*ecosystem, name)));
                        }
                        done
                    })
                })
                .collect();
            for worker in workers {
                for (i, answer) in worker.join().unwrap_or_default() {
                    if let Some(slot) = answers.get_mut(i) {
                        *slot = Some(answer);
                    }
                }
            }
        });
        answers
            .into_iter()
            .map(|a| a.unwrap_or_else(|| Err(RegistryError::Failed("not asked".to_string()))))
            .collect()
    }
}
