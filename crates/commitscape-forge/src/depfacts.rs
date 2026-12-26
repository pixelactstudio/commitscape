use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::time::Duration;

use commitscape_core::civil_from_unix;
use serde_json::Value;

use crate::registry::instant;
use crate::{ForgeError, GitHubClient, Remote};

pub const BATCH: usize = 20;
pub const SAMPLE: u64 = 100;
pub const YEAR: i64 = 365 * 86_400;
pub const AGAIN: usize = 12;
const PAUSE: Duration = Duration::from_secs(1);

pub type Fetched = (BTreeMap<String, RepoFacts>, BTreeSet<String>);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DepCommit {
    pub at: i64,
    pub login: Option<String>,
    pub email: Option<String>,
}

impl DepCommit {
    /// Who made the commit: the GitHub login, else the email in lower case; None when GitHub gives neither.
    pub fn person(&self) -> Option<String> {
        self.login
            .clone()
            .or_else(|| self.email.as_ref().map(|e| e.to_ascii_lowercase()))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoFacts {
    pub repo: String,
    pub archived: bool,
    pub pushed_at: Option<i64>,
    pub latest_release: Option<i64>,
    pub latest_tag: Option<String>,
    pub commits: Vec<DepCommit>,
    pub total_commits: u64,
    pub sampled: bool,
}

/// The key a repository's facts are kept under: `owner/name` in lower case.
pub fn slug(remote: &Remote) -> String {
    format!("{}/{}", remote.owner, remote.name).to_ascii_lowercase()
}

fn iso(unix: i64) -> String {
    let (year, month, day) = civil_from_unix(unix);
    let seconds = unix.rem_euclid(86_400);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        seconds / 3600,
        seconds % 3600 / 60,
        seconds % 60
    )
}

const FACTS: &str = "fragment facts on Repository {
  nameWithOwner isArchived pushedAt latestRelease { publishedAt tagName }
  defaultBranchRef { target { ... on Commit {
    history(since: $since, first: 100) { totalCount nodes { committedDate author { email user { login } } } }
  } } }
}";

/// The GraphQL query for `count` repositories at once, aliased `r0`, `r1`, …, with owner and name variables `o<i>` and `n<i>` and `$since`.
pub fn query(count: usize) -> String {
    let declared: Vec<String> = (0..count)
        .map(|i| format!("$o{i}: String!, $n{i}: String!"))
        .collect();
    let fields: Vec<String> = (0..count)
        .map(|i| format!("r{i}: repository(owner: $o{i}, name: $n{i}) {{ ...facts }}"))
        .collect();
    format!(
        "query($since: GitTimestamp!, {}) {{ {} }}\n{FACTS}",
        declared.join(", "),
        fields.join(" ")
    )
}

/// The variables for `query`: each repository's owner and name, and the start of the history asked for.
pub fn variables(repos: &[Remote], since: i64) -> Value {
    let mut vars = serde_json::Map::new();
    vars.insert("since".to_string(), Value::String(iso(since)));
    for (i, remote) in repos.iter().enumerate() {
        vars.insert(format!("o{i}"), Value::String(remote.owner.clone()));
        vars.insert(format!("n{i}"), Value::String(remote.name.clone()));
    }
    Value::Object(vars)
}

fn str_at(value: &Value, pointer: &str) -> Option<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn facts_of(repo: &Value) -> Option<RepoFacts> {
    let history = repo.pointer("/defaultBranchRef/target/history");
    let total_commits = history
        .and_then(|h| h.get("totalCount"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let commits = history
        .and_then(|h| h.get("nodes"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|node| {
            Some(DepCommit {
                at: str_at(node, "/committedDate")
                    .as_deref()
                    .and_then(instant)?,
                login: str_at(node, "/author/user/login"),
                email: str_at(node, "/author/email"),
            })
        })
        .collect();
    Some(RepoFacts {
        repo: str_at(repo, "/nameWithOwner")?,
        archived: repo.get("isArchived").and_then(Value::as_bool)?,
        pushed_at: str_at(repo, "/pushedAt").as_deref().and_then(instant),
        latest_release: str_at(repo, "/latestRelease/publishedAt")
            .as_deref()
            .and_then(instant),
        latest_tag: str_at(repo, "/latestRelease/tagName"),
        commits,
        total_commits,
        sampled: total_commits > SAMPLE,
    })
}

/// Each asked repository's facts from an answer to `query`, in the order asked, None for one GitHub does not have or gave no whole answer for; and which of them got no whole answer.
pub fn parse(
    body: &[u8],
    asked: usize,
) -> Result<(Vec<Option<RepoFacts>>, BTreeSet<usize>), ForgeError> {
    let answer: Value =
        serde_json::from_slice(body).map_err(|e| ForgeError::Unreadable(e.to_string()))?;
    let errors = answer
        .get("errors")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if errors
        .iter()
        .any(|e| e.get("type").and_then(Value::as_str) == Some("RATE_LIMITED"))
    {
        return Err(ForgeError::RateLimited { reset_at: None });
    }
    let Some(data) = answer.get("data").filter(|d| d.is_object()) else {
        let said = errors.first().and_then(|e| str_at(e, "/message"));
        return Err(ForgeError::Unreadable(
            said.unwrap_or_else(|| "no data in the answer".to_string()),
        ));
    };
    let said_of = |alias: &str, missing: bool| {
        errors.iter().any(|e| {
            str_at(e, "/path/0").as_deref() == Some(alias)
                && (e.get("type").and_then(Value::as_str) == Some("NOT_FOUND")) == missing
        })
    };
    let mut silent = BTreeSet::new();
    let facts = (0..asked)
        .map(|i| {
            let alias = format!("r{i}");
            let found = data
                .get(&alias)
                .and_then(facts_of)
                .filter(|_| !said_of(&alias, false));
            if found.is_none() && !said_of(&alias, true) {
                silent.insert(i);
            }
            found
        })
        .collect();
    Ok((facts, silent))
}

/// Asks GitHub about each repository's last year, twenty in a query, and keeps the facts by `slug`; repositories GitHub does not have are left out, and those it gave no whole answer for are named beside them.
pub fn fetch(client: &GitHubClient, repos: &[Remote], now: i64) -> Result<Fetched, ForgeError> {
    fetch_with(repos, PAUSE, |remotes| {
        client.graphql(&query(remotes.len()), variables(remotes, now - YEAR))
    })
}

/// `fetch` with the asking given: a query GitHub is too busy for, or that fails on the way, is asked again in halves after a pause, at most `AGAIN` more queries in all, and what still has no answer is named as unanswered. A spent rate limit or a refused token ends the asking and keeps what was answered; an error when nothing was.
pub fn fetch_with(
    repos: &[Remote],
    pause: Duration,
    mut ask: impl FnMut(&[Remote]) -> Result<Vec<u8>, ForgeError>,
) -> Result<Fetched, ForgeError> {
    let unique: BTreeMap<String, Remote> = repos.iter().map(|r| (slug(r), r.clone())).collect();
    let (keys, remotes): (Vec<String>, Vec<Remote>) = unique.into_iter().unzip();
    let mut found = BTreeMap::new();
    let mut unanswered = BTreeSet::new();
    let mut again = AGAIN;
    let mut answered = false;
    let mut why = None;
    let mut asking: VecDeque<(&[String], &[Remote])> =
        keys.chunks(BATCH).zip(remotes.chunks(BATCH)).collect();
    while let Some((keys, remotes)) = asking.pop_front() {
        let (answers, silent) = match ask(remotes).and_then(|b| parse(&b, remotes.len())) {
            Ok(read) => read,
            Err(e @ (ForgeError::RateLimited { .. } | ForgeError::BadToken)) => {
                why = Some(e);
                unanswered.extend(keys.iter().cloned());
                unanswered.extend(asking.iter().flat_map(|(keys, _)| keys.iter().cloned()));
                break;
            }
            Err(e) => {
                why = Some(e);
                let half = remotes.len() / 2;
                let halves = [
                    (keys.split_at(half).0, remotes.split_at(half).0),
                    (keys.split_at(half).1, remotes.split_at(half).1),
                ];
                for (keys, remotes) in halves.into_iter().filter(|(k, _)| !k.is_empty()) {
                    if again == 0 {
                        unanswered.extend(keys.iter().cloned());
                    } else {
                        again -= 1;
                        asking.push_back((keys, remotes));
                    }
                }
                std::thread::sleep(pause);
                continue;
            }
        };
        answered = true;
        for (i, (key, facts)) in keys.iter().zip(answers).enumerate() {
            if let Some(facts) = facts {
                found.insert(key.clone(), facts);
            } else if silent.contains(&i) {
                unanswered.insert(key.clone());
            }
        }
    }
    match why {
        Some(e) if !answered => Err(e),
        _ => Ok((found, unanswered)),
    }
}
