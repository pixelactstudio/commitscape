use std::collections::BTreeMap;
use std::path::PathBuf;

use clap::Args;
use commitscape_forge::{GitHub, GitHubClient, Remote};
use commitscape_index::{GixRepo, RepoSource};
use commitscape_report::sections::responses::{self, IssueTimes, PullTimes, Responses};
use serde_json::Value;

#[derive(Args)]
pub struct GatherArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// Where to write the answers, as one JSON object.
    #[arg(long, value_name = "FILE")]
    out: PathBuf,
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

/// Every Gathered Section of a repository, with whether GitHub answered: `remote` names it on GitHub (else its default remote does), and `github` asks with a token. A Section nobody could ask is null.
pub fn gathered(
    repo: &GixRepo,
    remote: Option<&Remote>,
    github: Option<&GitHubClient>,
) -> Gathered {
    let found = remote.cloned().or_else(|| remote_of(repo));
    let (responses, asked) = match (found, github) {
        (None, _) => (
            Value::Null,
            GitHubAsked::NotAsked("it has no GitHub remote".into()),
        ),
        (Some(_), None) => (
            Value::Null,
            GitHubAsked::NotAsked(
                "there is no GitHub token: set GITHUB_TOKEN or GH_TOKEN, or sign in with gh".into(),
            ),
        ),
        (Some(remote), Some(client)) => match GitHub::responses(client, &remote) {
            Ok(g) => (
                serde_json::to_value(responses_of(&g, crate::now())).unwrap_or(Value::Null),
                GitHubAsked::Read,
            ),
            Err(e) => (Value::Null, GitHubAsked::Failed(e.to_string())),
        },
    };
    Gathered {
        answers: BTreeMap::from([(responses::KEY.to_string(), responses)]),
        github: asked,
    }
}

/// `commitscape gather`: writes a repository's Gathered Sections as one JSON object, and says on stderr whether GitHub answered.
pub fn run(args: GatherArgs) -> anyhow::Result<()> {
    let repo = GixRepo::open(&args.repo)?;
    let client = GitHubClient::from_env();
    let g = gathered(&repo, None, client.as_ref());
    std::fs::write(&args.out, serde_json::to_vec(&g.answers)?)?;
    let why = match &g.github {
        GitHubAsked::Read => String::new(),
        GitHubAsked::NotAsked(why) | GitHubAsked::Failed(why) => format!(": {why}"),
    };
    eprintln!("github: {}{why}", g.github.word());
    println!("wrote {}", args.out.display());
    Ok(())
}
