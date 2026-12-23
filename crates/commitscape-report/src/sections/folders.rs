use serde::Serialize;

use super::ground::{Counted, Knower, RowMain};
use super::risk::Periods;
use crate::api::PersonRef;
use crate::presence::Presence;

pub const PATH: &str = "/api/folders";

pub const FOLDER_PATH: &str = "/api/folder";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Folders {
    pub window: String,
    pub place: String,
    pub periods: Periods,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub hotspots: u32,
    pub folders: Vec<FolderRow>,
    pub total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderRow {
    pub path: String,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub inside: Vec<InnerFolder>,
    pub inside_total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct InnerFolder {
    pub path: String,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderFacts {
    pub window: String,
    pub path: String,
    pub parent: Option<String>,
    pub parent_lines: u64,
    pub periods: Periods,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub fixes: u32,
    pub repo_commits: u32,
    pub repo_fixes: u32,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub holder: Option<FolderHolder>,
    pub next: Option<Knower>,
    pub folders: Vec<InnerFolder>,
    pub folders_total: u32,
    pub rows: Vec<FileLine>,
    pub rows_total: u32,
    pub longest: Vec<FileLine>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderHolder {
    pub person: PersonRef,
    pub state: Presence,
    pub files: u32,
    pub lines: u64,
    pub last: Option<i64>,
    pub since: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileLine {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspot: bool,
    pub main: Option<RowMain>,
    pub yours: Option<Counted>,
}
