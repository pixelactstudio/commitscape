use serde::Serialize;

pub const PATH: &str = "/api/ages";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum AgesBy {
    Lines,
    Files,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Ages {
    pub by: AgesBy,
    pub at: i64,
    pub place: String,
    pub years: Vec<i32>,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
    pub folders: Vec<FolderAge>,
    pub more: Option<MoreAges>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderAge {
    pub path: String,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MoreAges {
    pub folders: u32,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
}
