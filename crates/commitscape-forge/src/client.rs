use std::process::Command;
use std::time::Duration;

use crate::pace::{Api, Pace, AT_ONCE};
use crate::{ForgeError, Remote};

const ENDPOINT: &str = "https://api.github.com/graphql";

const REST: &str = "https://api.github.com";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    pub status: u16,
    pub body: Vec<u8>,
    pub last: Option<u64>,
}

/// The number of the last page a `Link` header names (`rel="last"`), if it names one.
pub fn last_page(link: &str) -> Option<u64> {
    link.split(',').find_map(|part| {
        if !part.contains("rel=\"last\"") {
            return None;
        }
        let url = part.split_once('<')?.1.split_once('>')?.0;
        url.split_once('?')?.1.split('&').find_map(|pair| {
            let (key, value) = pair.split_once('=')?;
            (key == "page").then(|| value.parse().ok()).flatten()
        })
    })
}

pub struct GitHubClient {
    token: String,
    agent: ureq::Agent,
    pace: Pace,
}

impl std::fmt::Debug for GitHubClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("GitHubClient")
    }
}

/// The GitHub token to ask with: `GITHUB_TOKEN`, then `GH_TOKEN`, then what `gh` is signed in with; None when there is none.
pub fn token_from(
    env: impl Fn(&str) -> Option<String>,
    gh: impl FnOnce() -> Option<String>,
) -> Option<String> {
    ["GITHUB_TOKEN", "GH_TOKEN"]
        .iter()
        .find_map(|name| {
            env(name)
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
        })
        .or_else(|| gh().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()))
}

fn gh_token() -> Option<String> {
    let out = Command::new("gh")
        .args(["auth", "token"])
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// What GitHub's answer to a GraphQL request means: its body when it answered, else why not, with a spent rate limit told apart.
pub fn read_answer(
    status: u16,
    remaining: Option<&str>,
    reset: Option<&str>,
    body: &[u8],
) -> Result<Vec<u8>, ForgeError> {
    let reset_at = reset.and_then(|r| r.trim().parse::<i64>().ok());
    let text = String::from_utf8_lossy(body).to_ascii_lowercase();
    match status {
        200 => Ok(body.to_vec()),
        401 => Err(ForgeError::BadToken),
        403 | 429 if remaining == Some("0") || text.contains("rate limit") => {
            Err(ForgeError::RateLimited { reset_at })
        }
        502..=504 => Err(ForgeError::Busy(status)),
        _ => Err(ForgeError::Failed(format!("GitHub answered {status}"))),
    }
}

impl GitHubClient {
    /// A client that asks GitHub's GraphQL API with this token.
    pub fn new(token: impl Into<String>) -> GitHubClient {
        GitHubClient {
            token: token.into(),
            agent: ureq::Agent::config_builder()
                .http_status_as_error(false)
                .timeout_global(Some(Duration::from_secs(60)))
                .max_idle_connections(AT_ONCE)
                .max_idle_connections_per_host(AT_ONCE)
                .user_agent(concat!("commitscape/", env!("CARGO_PKG_VERSION")))
                .build()
                .into(),
            pace: Pace::default(),
        }
    }

    /// A client with the token from `GITHUB_TOKEN`, `GH_TOKEN` or `gh auth token`; None when there is none.
    pub fn from_env() -> Option<GitHubClient> {
        token_from(|name| std::env::var(name).ok(), gh_token).map(GitHubClient::new)
    }

    /// Asks GitHub one GraphQL query about a repository, with `owner` and `name` as its variables, and returns the answer's body.
    pub fn repository_query(&self, remote: &Remote, query: &str) -> Result<Vec<u8>, ForgeError> {
        self.graphql(
            query,
            serde_json::json!({ "owner": remote.owner, "name": remote.name }),
        )
    }

    /// Asks GitHub one GraphQL query with these variables and returns the answer's body.
    pub fn graphql(
        &self,
        query: &str,
        variables: serde_json::Value,
    ) -> Result<Vec<u8>, ForgeError> {
        self.pace
            .run(Api::GraphQl, || self.graphql_now(query, variables))
    }

    fn graphql_now(
        &self,
        query: &str,
        variables: serde_json::Value,
    ) -> Result<Vec<u8>, ForgeError> {
        let body = serde_json::json!({ "query": query, "variables": variables });
        let mut response = self
            .agent
            .post(ENDPOINT)
            .header("authorization", &format!("bearer {}", self.token))
            .header("content-type", "application/json")
            .send(body.to_string())
            .map_err(|e| ForgeError::Failed(e.to_string()))?;
        let header = |name: &str| {
            response
                .headers()
                .get(name)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string)
        };
        let remaining = header("x-ratelimit-remaining");
        let reset = header("x-ratelimit-reset");
        let status = response.status().as_u16();
        let bytes = response
            .body_mut()
            .read_to_vec()
            .map_err(|e| ForgeError::Failed(e.to_string()))?;
        read_answer(status, remaining.as_deref(), reset.as_deref(), &bytes)
    }
}

impl GitHubClient {
    /// One GET of GitHub's REST API at `path` (from `/repos/…`) with `accept` as the media type: its status, body and the last page its `Link` header names. A refused token or a spent rate limit is an error; any other status is the caller's to read.
    pub fn rest(&self, path: &str, accept: &str) -> Result<Page, ForgeError> {
        self.pace.run(Api::Rest, || self.rest_now(path, accept))
    }

    fn rest_now(&self, path: &str, accept: &str) -> Result<Page, ForgeError> {
        let mut response = self
            .agent
            .get(&format!("{REST}{path}"))
            .header("authorization", &format!("bearer {}", self.token))
            .header("accept", accept)
            .header("x-github-api-version", "2022-11-28")
            .call()
            .map_err(|e| ForgeError::Failed(e.to_string()))?;
        let header = |name: &str| {
            response
                .headers()
                .get(name)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string)
        };
        let remaining = header("x-ratelimit-remaining");
        let reset = header("x-ratelimit-reset");
        let last = header("link").as_deref().and_then(last_page);
        let status = response.status().as_u16();
        let body = response
            .body_mut()
            .read_to_vec()
            .map_err(|e| ForgeError::Failed(e.to_string()))?;
        match read_answer(status, remaining.as_deref(), reset.as_deref(), &body) {
            Err(e @ (ForgeError::BadToken | ForgeError::RateLimited { .. })) => Err(e),
            _ => Ok(Page { status, body, last }),
        }
    }
}

/// The GraphQL query for the GitHub account of each commit's author, one aliased field a commit.
pub fn authors_query(shas: &[String]) -> String {
    let fields: Vec<String> = shas
        .iter()
        .enumerate()
        .map(|(i, sha)| {
            format!("c{i}: object(oid: \"{sha}\") {{ ... on Commit {{ author {{ user {{ login }} }} }} }}")
        })
        .collect();
    format!(
        "query($owner: String!, $name: String!) {{ repository(owner: $owner, name: $name) {{ {} }} }}",
        fields.join(" ")
    )
}

/// Each commit's author login from an answer to `authors_query`, in the order the commits were asked, None where GitHub links the commit to no account.
pub fn authors_from(body: &[u8], asked: usize) -> Vec<Option<String>> {
    let value: serde_json::Value = serde_json::from_slice(body).unwrap_or_default();
    (0..asked)
        .map(|i| {
            value
                .pointer(&format!("/data/repository/c{i}/author/user/login"))
                .and_then(serde_json::Value::as_str)
                .filter(|l| !l.is_empty())
                .map(str::to_string)
        })
        .collect()
}

impl GitHubClient {
    /// The GitHub login of each commit's author, asked in one request for at most a hundred commits; only full commit ids are asked.
    pub fn commit_authors(
        &self,
        remote: &Remote,
        shas: &[String],
    ) -> Result<Vec<Option<String>>, ForgeError> {
        let asked: Vec<String> = shas
            .iter()
            .take(100)
            .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .cloned()
            .collect();
        if asked.is_empty() {
            return Ok(vec![None; shas.len()]);
        }
        let body = self.repository_query(remote, &authors_query(&asked))?;
        let found = authors_from(&body, asked.len());
        Ok(shas
            .iter()
            .map(|s| {
                asked
                    .iter()
                    .position(|a| a == s)
                    .and_then(|i| found.get(i).cloned().flatten())
            })
            .collect())
    }
}
