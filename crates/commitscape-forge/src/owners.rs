use std::collections::BTreeMap;

use serde_json::Value;

use crate::depfacts::{slug, BATCH};
use crate::registry::instant;
use crate::{ForgeError, GitHubClient, Remote};

pub const PAGE: usize = 100;

pub type OwnedPage = (Vec<RepoState>, Option<String>);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoState {
    pub remote: Remote,
    pub private: bool,
    pub archived: bool,
    pub pushed_at: Option<i64>,
}

const STATE: &str = "fragment state on Repository { nameWithOwner isPrivate isArchived pushedAt }";

/// The GraphQL query for `count` repositories' state at once, aliased `r0`, `r1`, …, with owner and name variables `o<i>` and `n<i>`.
pub fn state_query(count: usize) -> String {
    let declared: Vec<String> = (0..count)
        .map(|i| format!("$o{i}: String!, $n{i}: String!"))
        .collect();
    let fields: Vec<String> = (0..count)
        .map(|i| format!("r{i}: repository(owner: $o{i}, name: $n{i}) {{ ...state }}"))
        .collect();
    format!(
        "query({}) {{ {} }}\n{STATE}",
        declared.join(", "),
        fields.join(" ")
    )
}

fn state_variables(repos: &[Remote]) -> Value {
    let mut vars = serde_json::Map::new();
    for (i, remote) in repos.iter().enumerate() {
        vars.insert(format!("o{i}"), Value::String(remote.owner.clone()));
        vars.insert(format!("n{i}"), Value::String(remote.name.clone()));
    }
    Value::Object(vars)
}

fn state_of(repo: &Value) -> Option<RepoState> {
    let name = repo.get("nameWithOwner")?.as_str()?;
    Some(RepoState {
        remote: Remote::parse(&format!("https://github.com/{name}"))?,
        private: repo.get("isPrivate")?.as_bool()?,
        archived: repo.get("isArchived")?.as_bool()?,
        pushed_at: repo
            .get("pushedAt")
            .and_then(Value::as_str)
            .and_then(instant),
    })
}

fn data_of(body: &[u8]) -> Result<Value, ForgeError> {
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
    match answer.get("data").filter(|d| d.is_object()) {
        Some(data) => Ok(data.clone()),
        None => Err(ForgeError::Unreadable(
            errors
                .first()
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("no data in the answer")
                .to_string(),
        )),
    }
}

/// Each asked repository's state from an answer to `state_query`, in the order asked; None for one GitHub does not have.
pub fn parse_states(body: &[u8], asked: usize) -> Result<Vec<Option<RepoState>>, ForgeError> {
    let data = data_of(body)?;
    Ok((0..asked)
        .map(|i| data.get(format!("r{i}")).and_then(state_of))
        .collect())
}

/// Asks GitHub whether each repository is private or archived and when it was last pushed to, twenty in a query, kept by `slug`.
pub fn states(
    client: &GitHubClient,
    repos: &[Remote],
) -> Result<BTreeMap<String, RepoState>, ForgeError> {
    let mut found = BTreeMap::new();
    for chunk in repos.chunks(BATCH) {
        let body = client.graphql(&state_query(chunk.len()), state_variables(chunk))?;
        for (remote, state) in chunk.iter().zip(parse_states(&body, chunk.len())?) {
            if let Some(state) = state {
                found.insert(slug(remote), state);
            }
        }
    }
    Ok(found)
}

pub const OWNED_QUERY: &str = "query($login: String!, $first: Int!, $after: String) {
  repositoryOwner(login: $login) {
    repositories(first: $first, after: $after, ownerAffiliations: [OWNER], orderBy: { field: PUSHED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ...state }
    }
  }
}
fragment state on Repository { nameWithOwner isPrivate isArchived pushedAt }";

/// One page of an answer to `OWNED_QUERY`: its repositories, and the cursor of the next page when there is one. None when GitHub has no such account.
pub fn parse_owned(body: &[u8]) -> Result<Option<OwnedPage>, ForgeError> {
    let data = data_of(body)?;
    let Some(repos) = data
        .get("repositoryOwner")
        .filter(|o| o.is_object())
        .and_then(|o| o.get("repositories"))
    else {
        return Ok(None);
    };
    let listed = repos
        .get("nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(state_of)
        .collect();
    let next = repos
        .pointer("/pageInfo/hasNextPage")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        .then(|| {
            repos
                .pointer("/pageInfo/endCursor")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .flatten();
    Ok(Some((listed, next)))
}

/// The repositories an organisation or user owns that the token can see, most recently pushed first, at most `limit`; None when GitHub has no such account.
pub fn owned(
    client: &GitHubClient,
    login: &str,
    limit: usize,
) -> Result<Option<Vec<RepoState>>, ForgeError> {
    let mut all: Vec<RepoState> = Vec::new();
    let mut after: Option<String> = None;
    while all.len() < limit {
        let first = (limit - all.len()).min(PAGE);
        let body = client.graphql(
            OWNED_QUERY,
            serde_json::json!({ "login": login, "first": first, "after": after }),
        )?;
        let Some((page, next)) = parse_owned(&body)? else {
            return Ok(None);
        };
        all.extend(page);
        match next {
            Some(cursor) => after = Some(cursor),
            None => break,
        }
    }
    all.truncate(limit);
    Ok(Some(all))
}
