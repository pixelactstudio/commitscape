use serde_json::Value;

use crate::client::Page;
use crate::manifests::Ecosystem;
use crate::pace::{each, AT_ONCE};
use crate::registry::{instant, Registries, RegistryError};
use crate::{ForgeError, GitHubClient, Remote};

pub const SCORECARD_API: &str = "https://api.securityscorecards.dev";
pub const DEPS_DEV_API: &str = "https://api.deps.dev";
pub const PER_PAGE: u64 = 100;
pub const PAGES_ASKED: u64 = 30;
pub const PAGES_LISTED: u64 = 400;
pub const POINTS_KEPT: usize = 200;
pub const PACKAGES_ASKED: usize = 10;

#[derive(Debug, Clone, PartialEq)]
pub struct Score {
    pub date: String,
    pub score: f64,
    pub commit: Option<String>,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Check {
    pub name: String,
    pub score: Option<u8>,
    pub reason: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthFile {
    pub name: &'static str,
    pub url: Option<String>,
    pub found: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Health {
    pub percentage: Option<u32>,
    pub files: Vec<HealthFile>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Used {
    pub ecosystem: Ecosystem,
    pub name: String,
    pub version: String,
    pub direct: u64,
    pub indirect: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Listed {
    Stars,
    Forks,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Growth {
    pub total: u64,
    pub points: Vec<(i64, u64)>,
    pub listed: u64,
    pub sampled: bool,
}

/// What OpenSSF Scorecard's answer for a repository says: the date it was scored, its score, the commit scored and each check's score (None when the check did not apply), reason and documentation.
pub fn score_from(body: &[u8]) -> Option<Score> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let checks = v
        .get("checks")
        .and_then(Value::as_array)
        .map(|checks| {
            checks
                .iter()
                .filter_map(|c| {
                    Some(Check {
                        name: c.get("name")?.as_str()?.to_string(),
                        score: c
                            .get("score")
                            .and_then(Value::as_i64)
                            .filter(|s| (0..=10).contains(s))
                            .and_then(|s| u8::try_from(s).ok()),
                        reason: c
                            .get("reason")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string(),
                        url: c
                            .pointer("/documentation/url")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Some(Score {
        date: v.get("date")?.as_str()?.to_string(),
        score: v.get("score")?.as_f64()?,
        commit: v
            .pointer("/repo/commit")
            .and_then(Value::as_str)
            .map(str::to_string),
        checks,
    })
}

/// OpenSSF Scorecard's latest result for a repository; Ok(None) when it has not scored it.
pub fn scorecard(registries: &Registries, remote: &Remote) -> Result<Option<Score>, RegistryError> {
    let url = format!(
        "{SCORECARD_API}/projects/github.com/{}/{}",
        remote.owner, remote.name
    );
    match registries.json("the repository", &url) {
        Ok(body) => score_from(&body)
            .map(Some)
            .ok_or_else(|| RegistryError::Unreadable("no score in the answer".to_string())),
        Err(RegistryError::NotFound(_)) => Ok(None),
        Err(e) => Err(e),
    }
}

const HEALTH_FILES: [(&str, &str); 6] = [
    ("README", "readme"),
    ("Licence", "license"),
    ("Code of conduct", "code_of_conduct"),
    ("Contributing", "contributing"),
    ("Issue templates", "issue_template"),
    ("Pull request template", "pull_request_template"),
];

/// The community standards in GitHub's community profile answer, with the security policy GitHub's GraphQL API names (`security`: its address, or None when it has none).
pub fn health_from(body: &[u8], security: Option<String>) -> Option<Health> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let files = v.get("files")?;
    let mut found: Vec<HealthFile> = HEALTH_FILES
        .iter()
        .map(|(name, key)| {
            let file = files.get(*key).filter(|f| !f.is_null()).or_else(|| {
                (*key == "code_of_conduct")
                    .then(|| files.get("code_of_conduct_file"))
                    .flatten()
                    .filter(|f| !f.is_null())
            });
            let url = file
                .and_then(|f| f.get("html_url").or_else(|| f.get("url")))
                .and_then(Value::as_str)
                .map(str::to_string);
            HealthFile {
                name,
                url,
                found: file.is_some(),
            }
        })
        .collect();
    found.push(HealthFile {
        name: "Security policy",
        found: security.is_some(),
        url: security,
    });
    Some(Health {
        percentage: v
            .get("health_percentage")
            .and_then(Value::as_u64)
            .and_then(|p| u32::try_from(p).ok()),
        files: found,
    })
}

const SECURITY: &str = "query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { isSecurityPolicyEnabled securityPolicyUrl }
}";

/// GitHub's community standards for a repository: its community profile and whether it has a security policy.
pub fn community(client: &GitHubClient, remote: &Remote) -> Result<Health, String> {
    let (page, security) = std::thread::scope(|scope| {
        let security = scope.spawn(|| client.repository_query(remote, SECURITY));
        let page = client.rest(
            &format!("/repos/{}/{}/community/profile", remote.owner, remote.name),
            "application/vnd.github+json",
        );
        (page, security.join())
    });
    let page = page.map_err(|e| e.to_string())?;
    if page.status != 200 {
        return Err(format!(
            "GitHub answered {} for its community profile",
            page.status
        ));
    }
    let security = security
        .ok()
        .and_then(Result::ok)
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| {
            let r = v.pointer("/data/repository")?;
            r.get("isSecurityPolicyEnabled")?
                .as_bool()
                .filter(|on| *on)?;
            Some(
                r.get("securityPolicyUrl")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            )
        });
    health_from(&page.body, security).ok_or_else(|| "GitHub's answer had no files".to_string())
}

/// The pages to ask of a list `last` pages long, at most `asked` of them, spread evenly from the first to the last.
pub fn pages_to_ask(last: u64, asked: u64) -> Vec<u64> {
    if last <= asked || asked < 2 {
        return (1..=last.min(asked.max(1))).collect();
    }
    let mut pages: Vec<u64> = (0..asked)
        .map(|i| 1 + (i * (last - 1) + (asked - 1) / 2) / (asked - 1))
        .collect();
    pages.dedup();
    pages
}

/// Keeps at most `max` points of a rising line, evenly spread, always its first and last.
pub fn thinned(points: Vec<(i64, u64)>, max: usize) -> Vec<(i64, u64)> {
    if points.len() <= max || max < 2 {
        return points;
    }
    let n = points.len();
    let mut kept: Vec<(i64, u64)> = (0..max)
        .filter_map(|i| points.get(i * (n - 1) / (max - 1)).copied())
        .collect();
    kept.dedup();
    kept
}

fn dates(body: &[u8], field: &str) -> Option<Vec<i64>> {
    let v: Value = serde_json::from_slice(body).ok()?;
    Some(
        v.as_array()?
            .iter()
            .filter_map(|item| item.get(field)?.as_str().and_then(instant))
            .collect(),
    )
}

/// The rising count a listed page adds to the line: each of its dates when the whole list is read, else its first and, on the last page, its last.
pub fn page_points(page: u64, dates: &[i64], whole: bool, last: bool) -> Vec<(i64, u64)> {
    let before = (page.saturating_sub(1)) * PER_PAGE;
    let counted = |i: usize, at: i64| (at, before + i as u64 + 1);
    if whole {
        return dates
            .iter()
            .enumerate()
            .map(|(i, at)| counted(i, *at))
            .collect();
    }
    let mut out: Vec<(i64, u64)> = dates
        .first()
        .map(|at| counted(0, *at))
        .into_iter()
        .collect();
    if last && dates.len() > 1 {
        out.extend(dates.last().map(|at| counted(dates.len() - 1, *at)));
    }
    out
}

/// What was read of GitHub's list of a repository's stars or forks.
#[derive(Debug, Clone)]
pub struct Listing {
    listed: Listed,
    points: Vec<(i64, u64)>,
    reached: u64,
    whole: bool,
}

/// GitHub's list of a repository's stars or forks, oldest first: at most 30 pages of 100 are read, spread evenly over the list when it is longer; GitHub lists only the first 400 pages. Of a page of forks read as a sample only the first is asked for, which GitHub answers many times faster than a hundred whole repositories.
pub fn listing(
    client: &GitHubClient,
    remote: &Remote,
    listed: Listed,
) -> Result<Listing, String> {
    let (list, accept) = match listed {
        Listed::Stars => ("stargazers?", "application/vnd.github.star+json"),
        Listed::Forks => ("forks?sort=oldest&", "application/vnd.github+json"),
    };
    listing_with(listed, |page, per_page| {
        client.rest(
            &format!(
                "/repos/{}/{}/{list}per_page={per_page}&page={page}",
                remote.owner, remote.name
            ),
            accept,
        )
    })
}

fn listing_with(
    listed: Listed,
    ask: impl Fn(u64, u64) -> Result<Page, ForgeError> + Sync,
) -> Result<Listing, String> {
    let field = match listed {
        Listed::Stars => "starred_at",
        Listed::Forks => "created_at",
    };
    let first = ask(1, PER_PAGE).map_err(|e| e.to_string())?;
    if first.status != 200 {
        return Err(refused(listed, first.status));
    }
    let first_dates = dates(&first.body, field).ok_or("GitHub's list could not be read")?;
    let last = first.last.unwrap_or(1).clamp(1, PAGES_LISTED);
    let pages = pages_to_ask(last, PAGES_ASKED);
    let whole = pages.len() as u64 == last;
    let mut points = page_points(1, &first_dates, whole, last == 1);
    let mut reached = first_dates.len() as u64;
    let more: Vec<u64> = pages.into_iter().filter(|p| *p > 1).collect();
    let alone = |page: u64| listed == Listed::Forks && !whole && page < last;
    let answers = each(&more, AT_ONCE, |&page| {
        if alone(page) {
            ask((page - 1) * PER_PAGE + 1, 1)
        } else {
            ask(page, PER_PAGE)
        }
    });
    for (page, read) in more.iter().copied().zip(answers) {
        let Ok(read) = read else { break };
        if read.status != 200 {
            break;
        }
        let Some(found) = dates(&read.body, field) else {
            break;
        };
        let here = match found.len() as u64 {
            1.. if alone(page) => PER_PAGE,
            listed => listed,
        };
        reached = (page - 1) * PER_PAGE + here;
        points.extend(page_points(page, &found, whole, page == last));
    }
    points.sort_unstable();
    Ok(Listing {
        listed,
        points,
        reached,
        whole,
    })
}

impl Listing {
    /// The stars or forks over time: the list's points, and today's count, `total`, which ends the line at `now`.
    pub fn growth(self, total: u64, now: i64) -> Result<Growth, String> {
        if self.points.is_empty() && self.reached == 0 && total > 0 {
            return Err(refused(self.listed, 403));
        }
        let mut points = thinned(self.points, POINTS_KEPT);
        if points
            .last()
            .is_none_or(|(at, count)| *count < total && *at <= now)
        {
            points.push((now, total.max(self.reached)));
        }
        Ok(Growth {
            total,
            points,
            listed: self.reached,
            sampled: !self.whole,
        })
    }
}

fn refused(listed: Listed, status: u16) -> String {
    match (listed, status) {
        (Listed::Stars, 403 | 404) => {
            "GitHub lists who starred a repository only to its admins and collaborators".to_string()
        }
        (_, status) => format!("GitHub answered {status}"),
    }
}

/// A repository's star and fork counts now, from GitHub's REST API.
pub fn counts(client: &GitHubClient, remote: &Remote) -> Result<(u64, u64), String> {
    let page = client
        .rest(
            &format!("/repos/{}/{}", remote.owner, remote.name),
            "application/vnd.github+json",
        )
        .map_err(|e| e.to_string())?;
    if page.status != 200 {
        return Err(format!("GitHub answered {}", page.status));
    }
    let v: Value = serde_json::from_slice(&page.body).map_err(|e| e.to_string())?;
    let count = |k: &str| v.get(k).and_then(Value::as_u64).unwrap_or(0);
    Ok((count("stargazers_count"), count("forks_count")))
}

/// deps.dev's name for an ecosystem it counts dependents in: npm, Cargo, Maven and PyPI.
pub fn deps_dev_system(ecosystem: Ecosystem) -> Option<&'static str> {
    match ecosystem {
        Ecosystem::Npm => Some("npm"),
        Ecosystem::Cargo => Some("cargo"),
        Ecosystem::Maven => Some("maven"),
        Ecosystem::Python => Some("pypi"),
        _ => None,
    }
}

/// A name or version written into a deps.dev path, every byte but letters, digits and `-._~` escaped.
pub fn escaped(text: &str) -> String {
    text.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// The version deps.dev installs when none is asked for, from its package answer.
pub fn default_version(body: &[u8]) -> Option<String> {
    let v: Value = serde_json::from_slice(body).ok()?;
    v.get("versions")?
        .as_array()?
        .iter()
        .find(|x| x.get("isDefault").and_then(Value::as_bool) == Some(true))?
        .pointer("/versionKey/version")?
        .as_str()
        .map(str::to_string)
}

/// Whether deps.dev's version answer names this GitHub repository as the package's source.
pub fn comes_from(body: &[u8], remote: &Remote) -> bool {
    let want = format!("github.com/{}/{}", remote.owner, remote.name).to_ascii_lowercase();
    let Ok(v) = serde_json::from_slice::<Value>(body) else {
        return false;
    };
    v.get("relatedProjects")
        .and_then(Value::as_array)
        .is_some_and(|projects| {
            projects.iter().any(|p| {
                p.get("relationType").and_then(Value::as_str) == Some("SOURCE_REPO")
                    && p.pointer("/projectKey/id")
                        .and_then(Value::as_str)
                        .is_some_and(|id| id.to_ascii_lowercase() == want)
            })
        })
}

/// The dependent counts in deps.dev's dependents answer: all, direct and indirect.
pub fn dependents_from(body: &[u8]) -> Option<(u64, u64, u64)> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let n = |k: &str| v.get(k).and_then(Value::as_u64);
    Some((
        n("dependentCount")?,
        n("directDependentCount").unwrap_or(0),
        n("indirectDependentCount").unwrap_or(0),
    ))
}

/// How many packages depend on each package a repository publishes, from deps.dev: the packages its manifests name for themselves (at most ten) in npm, Cargo, Maven and PyPI, each at the version deps.dev installs by default, kept only when deps.dev names this repository as its source. Packages deps.dev does not know are left out; an error only when deps.dev could not be read at all.
pub fn dependents(
    registries: &Registries,
    remote: &Remote,
    own: &[(Ecosystem, String)],
) -> Result<Vec<Used>, String> {
    let asked: Vec<&(Ecosystem, String)> = own
        .iter()
        .filter(|(e, _)| deps_dev_system(*e).is_some())
        .take(PACKAGES_ASKED)
        .collect();
    let answers = each(&asked, PACKAGES_ASKED, |(ecosystem, name)| {
        used(registries, remote, *ecosystem, name)
    });
    let mut found = Vec::new();
    let mut failed: Option<String> = None;
    let mut read = false;
    for (known, answer) in answers {
        read |= known;
        match answer {
            Ok(used) => found.extend(used),
            Err(e) => failed = Some(e.to_string()),
        }
    }
    match failed {
        Some(why) if !read && found.is_empty() => Err(format!("deps.dev could not be read: {why}")),
        _ => Ok(found),
    }
}

fn used(
    registries: &Registries,
    remote: &Remote,
    ecosystem: Ecosystem,
    name: &str,
) -> (bool, Result<Option<Used>, RegistryError>) {
    let Some(system) = deps_dev_system(ecosystem) else {
        return (false, Ok(None));
    };
    let package = format!(
        "{DEPS_DEV_API}/v3/systems/{system}/packages/{}",
        escaped(name)
    );
    let version = match registries.json(name, &package) {
        Ok(body) => match default_version(&body) {
            Some(version) => version,
            None => return (true, Ok(None)),
        },
        Err(RegistryError::NotFound(_)) => return (true, Ok(None)),
        Err(e) => return (false, Err(e)),
    };
    let at = format!("{package}/versions/{}", escaped(&version));
    match registries.json(name, &at) {
        Ok(body) if comes_from(&body, remote) => {}
        Ok(_) | Err(RegistryError::NotFound(_)) => return (true, Ok(None)),
        Err(e) => return (true, Err(e)),
    }
    let counted = format!(
        "{DEPS_DEV_API}/v3alpha/systems/{system}/packages/{}/versions/{}:dependents",
        escaped(name),
        escaped(&version)
    );
    let answer = match registries.json(name, &counted) {
        Ok(body) => Ok(
            dependents_from(&body).map(|(total, direct, indirect)| Used {
                ecosystem,
                name: name.to_string(),
                version,
                direct,
                indirect,
                total,
            }),
        ),
        Err(RegistryError::NotFound(_)) => Ok(None),
        Err(e) => Err(e),
    };
    (true, answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_page_is_read_from_the_link_header() {
        let link = "<https://api.github.com/repositories/1/stargazers?per_page=100&page=2>; rel=\"next\", <https://api.github.com/repositories/1/stargazers?per_page=100&page=37>; rel=\"last\"";
        assert_eq!(crate::client::last_page(link), Some(37));
        assert_eq!(
            crate::client::last_page("<https://x/y?page=2>; rel=\"next\""),
            None
        );
    }

    #[test]
    fn pages_are_all_read_when_few_and_spread_evenly_when_many() {
        assert_eq!(pages_to_ask(1, 30), vec![1]);
        assert_eq!(pages_to_ask(5, 30), vec![1, 2, 3, 4, 5]);
        assert_eq!(pages_to_ask(30, 30), (1..=30).collect::<Vec<_>>());
        let spread = pages_to_ask(400, 30);
        assert_eq!(spread.len(), 30);
        assert_eq!(spread.first(), Some(&1));
        assert_eq!(spread.last(), Some(&400));
        assert!(spread.windows(2).all(|w| w.first() < w.get(1)));
    }

    #[test]
    fn a_page_adds_its_counts_after_the_pages_before_it() {
        assert_eq!(
            page_points(3, &[10, 20, 30], false, true),
            vec![(10, 201), (30, 203)]
        );
        assert_eq!(page_points(1, &[5, 6], true, true), vec![(5, 1), (6, 2)]);
        assert_eq!(page_points(2, &[7, 8, 9], false, false), vec![(7, 101)]);
    }

    #[test]
    fn forks_read_one_a_page_draw_the_line_whole_pages_draw() {
        for count in [1u64, 100, 101, 2950, 3000, 3001, 12_345, 40_000] {
            let asked = std::sync::atomic::AtomicU64::new(0);
            let ask = |page: u64, per_page: u64| {
                asked.fetch_add(per_page, std::sync::atomic::Ordering::Relaxed);
                let nodes: Vec<Value> = ((page - 1) * per_page..(page * per_page).min(count))
                    .map(|i| crate::depfacts::iso(1_600_000_000 + i as i64 * 977))
                    .map(|at| serde_json::json!({ "starred_at": at, "created_at": at }))
                    .collect();
                Ok(Page {
                    status: 200,
                    body: serde_json::to_vec(&nodes).unwrap_or_default(),
                    last: (count > per_page).then(|| count.div_ceil(per_page)),
                })
            };
            let line = |listed| {
                listing_with(listed, ask).and_then(|list| list.growth(count + 7, 1_800_000_000))
            };
            let whole = line(Listed::Stars);
            let read = asked.swap(0, std::sync::atomic::Ordering::Relaxed);
            assert_eq!(line(Listed::Forks), whole, "{count} forks");
            if count > 3000 {
                assert!(asked.into_inner() * 10 < read);
            }
        }
    }

    #[test]
    fn thinning_keeps_the_first_and_last_points() {
        let points: Vec<(i64, u64)> = (0..1000).map(|i| (i, i as u64 + 1)).collect();
        let kept = thinned(points, 200);
        assert!(kept.len() <= 200);
        assert_eq!(kept.first(), Some(&(0, 1)));
        assert_eq!(kept.last(), Some(&(999, 1000)));
    }

    #[test]
    fn a_scorecard_answer_gives_its_date_score_and_checks() {
        let body = br#"{"date":"2026-12-01","repo":{"name":"github.com/acme/rocket","commit":"abc"},"score":6.4,"checks":[{"name":"Maintained","score":10,"reason":"30 commits","documentation":{"url":"https://example.com/maintained"}},{"name":"Packaging","score":-1,"reason":"no published package"}]}"#;
        let score = score_from(body);
        assert_eq!(
            score,
            Some(Score {
                date: "2026-12-01".to_string(),
                score: 6.4,
                commit: Some("abc".to_string()),
                checks: vec![
                    Check {
                        name: "Maintained".to_string(),
                        score: Some(10),
                        reason: "30 commits".to_string(),
                        url: Some("https://example.com/maintained".to_string()),
                    },
                    Check {
                        name: "Packaging".to_string(),
                        score: None,
                        reason: "no published package".to_string(),
                        url: None,
                    },
                ],
            })
        );
    }

    #[test]
    fn the_community_profile_names_each_file_found_and_missing() {
        let body = br#"{"health_percentage":71,"files":{"readme":{"html_url":"https://github.com/acme/rocket/blob/main/README.md"},"license":{"name":"MIT License","html_url":"https://github.com/acme/rocket/blob/main/LICENSE"},"code_of_conduct":null,"code_of_conduct_file":{"html_url":"https://github.com/acme/rocket/blob/main/CODE_OF_CONDUCT.md"},"contributing":null,"issue_template":null,"pull_request_template":null}}"#;
        let health = health_from(body, None);
        let Some(health) = health else {
            panic!("no health read");
        };
        assert_eq!(health.percentage, Some(71));
        let found: Vec<(&str, bool)> = health.files.iter().map(|f| (f.name, f.found)).collect();
        assert_eq!(
            found,
            vec![
                ("README", true),
                ("Licence", true),
                ("Code of conduct", true),
                ("Contributing", false),
                ("Issue templates", false),
                ("Pull request template", false),
                ("Security policy", false),
            ]
        );
    }

    #[test]
    fn deps_dev_answers_are_read() {
        assert_eq!(escaped("@scope/name"), "%40scope%2Fname");
        assert_eq!(escaped("org.acme:rocket"), "org.acme%3Arocket");
        let package = br#"{"versions":[{"versionKey":{"version":"1.0.0"},"isDefault":false},{"versionKey":{"version":"1.2.0"},"isDefault":true}]}"#;
        assert_eq!(default_version(package), Some("1.2.0".to_string()));
        let version = br#"{"relatedProjects":[{"projectKey":{"id":"github.com/Acme/Rocket"},"relationType":"SOURCE_REPO"}]}"#;
        let remote = Remote {
            host: crate::Host::GitHub,
            owner: "acme".to_string(),
            name: "rocket".to_string(),
        };
        assert!(comes_from(version, &remote));
        assert!(!comes_from(br#"{"relatedProjects":[]}"#, &remote));
        assert_eq!(
            dependents_from(
                br#"{"dependentCount":12,"directDependentCount":5,"indirectDependentCount":9}"#
            ),
            Some((12, 5, 9))
        );
    }
}
