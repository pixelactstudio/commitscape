use serde::Serialize;

use crate::api::{PersonRef, Release};

pub const PATH: &str = "/api/days";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Days {
    pub window: String,
    pub first_day: i64,
    pub commits: Vec<u32>,
    pub people: Vec<u32>,
    pub added: Option<Vec<u64>>,
    pub removed: Option<Vec<u64>>,
    pub largest: Option<LargestDay>,
    pub marks: Vec<PersonMark>,
    pub marks_total: u32,
    pub kinds: Vec<String>,
    pub months: Vec<KindMonth>,
    pub releases: Vec<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LargestDay {
    pub day: i64,
    pub commits: u32,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub main: Option<MainCommit>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MainCommit {
    pub sha: String,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonMark {
    pub day: i64,
    pub person: PersonRef,
    pub first: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct KindMonth {
    pub start: i64,
    pub commits: u32,
    pub kinds: Vec<u32>,
}
