use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use commitscape_core::civil_from_unix;
use serde_json::Value;

use crate::registry::instant;
use crate::{ForgeError, GitHubClient, Remote};

pub const BATCH: usize = 10;
pub const AT_ONCE: usize = 6;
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

/// Asks GitHub about each repository's last year, at most ten in a query and six queries at a time, and keeps the facts by `slug`; repositories GitHub does not have are left out, and those it gave no whole answer for are named beside them.
pub fn fetch(client: &GitHubClient, repos: &[Remote], now: i64) -> Result<Fetched, ForgeError> {
    fetch_with(repos, PAUSE, AT_ONCE, |remotes| {
        client.graphql(&query(remotes.len()), variables(remotes, now - YEAR))
    })
}

type Part<'a> = (&'a [String], &'a [Remote]);

struct Asking<'a> {
    parts: VecDeque<Part<'a>>,
    running: usize,
    again: usize,
    over: bool,
    answered: bool,
    why: Option<ForgeError>,
    found: BTreeMap<String, RepoFacts>,
    unanswered: BTreeSet<String>,
}

impl<'a> Asking<'a> {
    fn answered(
        &mut self,
        (keys, _): Part<'a>,
        (answers, silent): (Vec<Option<RepoFacts>>, BTreeSet<usize>),
    ) {
        self.answered = true;
        for (i, (key, facts)) in keys.iter().zip(answers).enumerate() {
            if let Some(facts) = facts {
                self.found.insert(key.clone(), facts);
            } else if silent.contains(&i) {
                self.unanswered.insert(key.clone());
            }
        }
    }

    fn refused(&mut self, (keys, _): Part<'a>, why: ForgeError) {
        self.why = Some(why);
        self.over = true;
        self.unanswered.extend(keys.iter().cloned());
        for (keys, _) in std::mem::take(&mut self.parts) {
            self.unanswered.extend(keys.iter().cloned());
        }
    }

    fn failed(&mut self, (keys, remotes): Part<'a>, why: ForgeError) {
        self.why = Some(why);
        let half = remotes.len() / 2;
        let (first, second) = (keys.split_at(half), remotes.split_at(half));
        for (keys, remotes) in [(first.0, second.0), (first.1, second.1)] {
            if keys.is_empty() {
                continue;
            }
            if self.again == 0 || self.over {
                self.unanswered.extend(keys.iter().cloned());
            } else {
                self.again -= 1;
                self.parts.push_back((keys, remotes));
            }
        }
    }
}

/// `fetch` with the asking given and at most `at_once` queries at a time: a query GitHub is too busy for, or that fails on the way, is asked again in halves after a pause, at most `AGAIN` more queries in all, and what still has no answer is named as unanswered. A spent rate limit or a refused token ends the asking and keeps what was answered; an error when nothing was.
pub fn fetch_with(
    repos: &[Remote],
    pause: Duration,
    at_once: usize,
    ask: impl Fn(&[Remote]) -> Result<Vec<u8>, ForgeError> + Sync,
) -> Result<Fetched, ForgeError> {
    let unique: BTreeMap<String, Remote> = repos.iter().map(|r| (slug(r), r.clone())).collect();
    let (keys, remotes): (Vec<String>, Vec<Remote>) = unique.into_iter().unzip();
    let size = keys.len().div_ceil(at_once.max(1)).clamp(1, BATCH);
    let parts: VecDeque<Part<'_>> = keys.chunks(size).zip(remotes.chunks(size)).collect();
    let workers = at_once.clamp(1, parts.len().max(1));
    let asking = Mutex::new(Asking {
        parts,
        running: 0,
        again: AGAIN,
        over: false,
        answered: false,
        why: None,
        found: BTreeMap::new(),
        unanswered: BTreeSet::new(),
    });
    let changed = Condvar::new();
    let work = || {
        let mut state = asking.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            let Some(part) = state.parts.pop_front() else {
                if state.running == 0 {
                    return;
                }
                state = changed.wait(state).unwrap_or_else(|e| e.into_inner());
                continue;
            };
            state.running += 1;
            drop(state);
            let answer = ask(part.1).and_then(|body| parse(&body, part.1.len()));
            let failed = matches!(
                &answer,
                Err(e) if !matches!(e, ForgeError::RateLimited { .. } | ForgeError::BadToken)
            );
            if failed {
                std::thread::sleep(pause);
            }
            state = asking.lock().unwrap_or_else(|e| e.into_inner());
            state.running -= 1;
            match answer {
                Ok(read) => state.answered(part, read),
                Err(e) if failed => state.failed(part, e),
                Err(e) => state.refused(part, e),
            }
            changed.notify_all();
        }
    };
    std::thread::scope(|scope| {
        for _ in 1..workers {
            scope.spawn(work);
        }
        work();
    });
    let asked = asking.into_inner().unwrap_or_else(|e| e.into_inner());
    match asked.why {
        Some(e) if !asked.answered => Err(e),
        _ => Ok((asked.found, asked.unanswered)),
    }
}
