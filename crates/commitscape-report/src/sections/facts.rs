use serde::Serialize;

use super::ground::Counted;
use super::risk::Periods;
use crate::api::PersonRef;

pub const PATH: &str = "/api/file/facts";

pub const COMMIT_PATH: &str = "/api/commit/facts";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileFacts {
    pub window: String,
    pub path: String,
    pub periods: Periods,
    pub lines: u32,
    pub longer: u32,
    pub files: u32,
    pub hotspot: bool,
    pub churn_rank: Option<u32>,
    pub changed: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub fixes: u32,
    pub repo_commits: u32,
    pub repo_fixes: u32,
    pub first: Option<FileMoment>,
    pub last: Option<FileMoment>,
    pub released: Option<FileReleased>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileMoment {
    pub sha: String,
    pub time: i64,
    pub subject: String,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileReleased {
    pub since: String,
    pub held: u32,
    pub of: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitFacts {
    pub sha: String,
    pub files: Vec<CommitFileFact>,
    pub files_total: u32,
    pub hotspots: u32,
    pub test: CommitTest,
    pub after: Vec<LaterCommit>,
    pub after_total: u32,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum CommitTest {
    With,
    Without,
    None,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitFileFact {
    pub path: String,
    pub role: String,
    pub lines: Option<u32>,
    pub churn: u32,
    pub hotspot: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LaterCommit {
    pub sha: String,
    pub time: i64,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub files: u32,
}
