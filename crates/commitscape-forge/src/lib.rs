use std::process::Command;

use commitscape_core::parse_iso8601;
use serde::{Deserialize, Serialize};

pub mod client;
pub mod depfacts;
pub mod manifests;
pub mod osv;
pub mod owners;
pub mod pace;
pub mod registry;
pub mod signals;

pub use client::GitHubClient;

fn gh_graphql(remote: &Remote, query: &str, cache: &str) -> Result<Vec<u8>, ForgeError> {
    let out = Command::new("gh")
        .args(["api", "graphql", "--cache", cache])
        .args(["-f", &format!("owner={}", remote.owner)])
        .args(["-f", &format!("name={}", remote.name)])
        .args(["-f", &format!("query={query}")])
        .env("GH_PROMPT_DISABLED", "1")
        .output()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => ForgeError::NoCli,
            _ => ForgeError::Failed(e.to_string()),
        })?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let first = stderr.lines().next().unwrap_or_default().trim().to_string();
        return Err(if stderr.contains("gh auth login") {
            ForgeError::NotSignedIn
        } else if stderr.contains("Could not resolve to a Repository") {
            ForgeError::NotFound(format!("{}/{}", remote.owner, remote.name))
        } else {
            ForgeError::Failed(first)
        });
    }
    Ok(out.stdout)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Host {
    GitHub,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Remote {
    pub host: Host,
    pub owner: String,
    pub name: String,
}

impl Remote {
    pub fn parse(url: &str) -> Option<Remote> {
        let url = url.trim();
        let schemed = ["https://", "http://", "ssh://", "git+ssh://", "git://"]
            .iter()
            .find_map(|scheme| url.strip_prefix(scheme));
        let (host, path) = match schemed {
            Some(rest) => {
                let (authority, path) = rest.split_once('/')?;
                let host = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
                (host.split(':').next()?, path)
            }
            None => {
                let (authority, path) = url.split_once(':')?;
                (
                    authority.rsplit_once('@').map_or(authority, |(_, h)| h),
                    path,
                )
            }
        };
        if !matches!(
            host.to_ascii_lowercase().as_str(),
            "github.com" | "www.github.com"
        ) {
            return None;
        }
        let path = path.trim_end_matches('/');
        let path = path.strip_suffix(".git").unwrap_or(path);
        let (owner, name) = path.split_once('/')?;
        let usable = |s: &str| !s.is_empty() && !s.contains('/');
        (usable(owner) && usable(name)).then(|| Remote {
            host: Host::GitHub,
            owner: owner.to_string(),
            name: name.to_string(),
        })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct GitHub {
    pub archived: bool,
    pub stars: u64,
    pub recent_issues: Vec<Issue>,
    pub recent_pulls: Vec<Pull>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Issue {
    pub created: i64,
    pub first_answer: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pull {
    pub created: i64,
    pub first_review: Option<i64>,
    pub merged: Option<i64>,
}

#[derive(Debug, thiserror::Error)]
pub enum ForgeError {
    #[error("the GitHub CLI (gh) is not installed")]
    NoCli,
    #[error("gh is not signed in; run `gh auth login`")]
    NotSignedIn,
    #[error("GitHub has no repository {0} that this account can see")]
    NotFound(String),
    #[error("gh failed: {0}")]
    Failed(String),
    #[error("GitHub answered {0}")]
    Busy(u16),
    #[error("GitHub's answer could not be read: {0}")]
    Unreadable(String),
    #[error("GitHub refused the token")]
    BadToken,
    #[error("GitHub's rate limit for this token is spent{}", reset_at.map(|t| format!(" until {t} (unix seconds)")).unwrap_or_default())]
    RateLimited { reset_at: Option<i64> },
}

const QUERY: &str = "query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    isArchived
    recentIssues: issues(last: 100) {
      nodes { createdAt author { login } comments(first: 5) { nodes { createdAt author { login __typename } } } }
    }
  }
}";

const ISSUES: &str = "query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    isArchived
    stargazerCount
    recentIssues: issues(last: 100) {
      nodes { createdAt author { login } comments(first: 5) { nodes { createdAt author { login __typename } } } }
    }
  }
}";

const PULLS: &str = "query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    isArchived
    recentPullRequests: pullRequests(last: 100) {
      nodes {
        createdAt mergedAt author { login __typename }
        reviews(first: 5) { nodes { createdAt author { login __typename } } }
      }
    }
  }
}";

fn by_someone_else<'c>(
    comments: impl Iterator<Item = &'c CommentNode> + 'c,
    author: Option<&'c String>,
) -> impl Iterator<Item = i64> + 'c {
    comments
        .filter(|c| c.author.as_ref().is_none_or(|a| !a.is_bot()))
        .filter(move |c| c.author.as_ref().map(|a| &a.login) != author)
        .filter_map(|c| parse_iso8601(&c.created_at))
}

impl GitHub {
    pub fn fetch(remote: &Remote) -> Result<GitHub, ForgeError> {
        GitHub::from_graphql(&gh_graphql(remote, QUERY, "1h")?)
    }

    /// Asks GitHub in two queries at once whether a repository is archived, its stars, and its last 100 issues and pull requests with when each was first answered, reviewed and merged; pull requests a Bot opened are left out.
    pub fn responses(client: &GitHubClient, remote: &Remote) -> Result<GitHub, ForgeError> {
        let ask = |query: &str| {
            let json = client.repository_query(remote, query)?;
            GitHub::read(&json, &format!("{}/{}", remote.owner, remote.name))
        };
        let (issues, pulls) = std::thread::scope(|scope| {
            let pulls = scope.spawn(|| ask(PULLS));
            let issues = ask(ISSUES);
            let pulls = pulls
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic));
            (issues, pulls)
        });
        Ok(GitHub {
            recent_pulls: pulls?.recent_pulls,
            ..issues?
        })
    }

    pub fn from_graphql(json: &[u8]) -> Result<GitHub, ForgeError> {
        GitHub::read(json, "asked for")
    }

    fn read(json: &[u8], name: &str) -> Result<GitHub, ForgeError> {
        let response: Response =
            serde_json::from_slice(json).map_err(|e| ForgeError::Unreadable(e.to_string()))?;
        let kind = |k: &str| response.errors.iter().any(|e| e.kind.as_deref() == Some(k));
        if kind("RATE_LIMITED") {
            return Err(ForgeError::RateLimited { reset_at: None });
        }
        let Some(r) = response.data.and_then(|d| d.repository) else {
            if kind("NOT_FOUND") {
                return Err(ForgeError::NotFound(name.to_string()));
            }
            let said = response.errors.first().map(|e| e.message.clone());
            return Err(ForgeError::Unreadable(
                said.unwrap_or_else(|| "no repository in the answer".to_string()),
            ));
        };
        Ok(GitHub {
            archived: r.is_archived,
            stars: r.stargazer_count,
            recent_pulls: r
                .recent_pull_requests
                .nodes
                .into_iter()
                .filter(|p| p.author.as_ref().is_none_or(|a| !a.is_bot()))
                .filter_map(|p| {
                    let author = p.author.map(|a| a.login);
                    let first_review =
                        by_someone_else(p.reviews.nodes.iter(), author.as_ref()).min();
                    Some(Pull {
                        created: parse_iso8601(&p.created_at)?,
                        first_review,
                        merged: p.merged_at.as_deref().and_then(parse_iso8601),
                    })
                })
                .collect(),
            recent_issues: r
                .recent_issues
                .nodes
                .into_iter()
                .filter_map(|i| {
                    let author = i.author.map(|a| a.login);
                    let first_answer =
                        by_someone_else(i.comments.nodes.iter(), author.as_ref()).next();
                    Some(Issue {
                        created: parse_iso8601(&i.created_at)?,
                        first_answer,
                    })
                })
                .collect(),
        })
    }
}

#[derive(Deserialize)]
struct Response {
    data: Option<Data>,
    #[serde(default)]
    errors: Vec<GraphQlError>,
}

#[derive(Deserialize)]
struct GraphQlError {
    #[serde(rename = "type", default)]
    kind: Option<String>,
    #[serde(default)]
    message: String,
}

#[derive(Deserialize)]
struct Data {
    repository: Option<Repository>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Repository {
    is_archived: bool,
    #[serde(default)]
    stargazer_count: u64,
    #[serde(default)]
    recent_issues: Nodes<IssueNode>,
    #[serde(default)]
    recent_pull_requests: Nodes<PullNode>,
}

#[derive(Deserialize)]
struct Nodes<T> {
    nodes: Vec<T>,
}

impl<T> Default for Nodes<T> {
    fn default() -> Self {
        Nodes { nodes: Vec::new() }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PullNode {
    created_at: String,
    #[serde(default)]
    merged_at: Option<String>,
    #[serde(default)]
    author: Option<Login>,
    #[serde(default)]
    reviews: CommentNodes,
}

#[derive(Deserialize)]
struct Login {
    login: String,
    #[serde(rename = "__typename", default)]
    kind: Option<String>,
}

impl Login {
    fn is_bot(&self) -> bool {
        self.kind.as_deref() == Some("Bot") || commitscape_core::is_bot_name(&self.login)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IssueNode {
    created_at: String,
    #[serde(default)]
    author: Option<Login>,
    #[serde(default)]
    comments: CommentNodes,
}

#[derive(Deserialize, Default)]
struct CommentNodes {
    #[serde(default)]
    nodes: Vec<CommentNode>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommentNode {
    created_at: String,
    #[serde(default)]
    author: Option<Login>,
}
