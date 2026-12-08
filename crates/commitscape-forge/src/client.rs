use std::process::Command;
use std::time::Duration;

use crate::{ForgeError, Remote};

const ENDPOINT: &str = "https://api.github.com/graphql";

pub struct GitHubClient {
    token: String,
    agent: ureq::Agent,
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
                .user_agent(concat!("commitscape/", env!("CARGO_PKG_VERSION")))
                .build()
                .into(),
        }
    }

    /// A client with the token from `GITHUB_TOKEN`, `GH_TOKEN` or `gh auth token`; None when there is none.
    pub fn from_env() -> Option<GitHubClient> {
        token_from(|name| std::env::var(name).ok(), gh_token).map(GitHubClient::new)
    }

    /// Asks GitHub one GraphQL query about a repository, with `owner` and `name` as its variables, and returns the answer's body.
    pub fn repository_query(&self, remote: &Remote, query: &str) -> Result<Vec<u8>, ForgeError> {
        let body = serde_json::json!({
            "query": query,
            "variables": { "owner": remote.owner, "name": remote.name },
        });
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
