use serde::Serialize;

use super::ground::{Knower, RowMain};
use super::landscape::Numbers;
use crate::api::{PersonCommits, PersonRef, Release};

pub const PATH: &str = "/api/outline";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Outline {
    pub anchor: i64,
    pub first_commit: Option<i64>,
    pub last_commit: Option<i64>,
    pub last_by: Option<PersonRef>,
    pub commits: u32,
    pub people: u32,
    pub files: u32,
    pub folders: u32,
    pub code_lines: u64,
    pub language: Option<LanguageShare>,
    pub maintainers: Vec<PersonRef>,
    pub maintainers_total: u32,
    pub known: u32,
    pub year: Numbers,
    pub year_before: Numbers,
    pub bus_factor: Option<u32>,
    pub bus_factor_before: Option<u32>,
    pub year_people: Vec<PersonCommits>,
    pub most: Option<RowMain>,
    pub without_active: u64,
    pub without_active_share: f64,
    pub releases: OutlineReleases,
    pub weeks_start: i64,
    pub weeks: Vec<u32>,
    pub waiting: Option<Vec<u32>>,
    pub left_behind: Option<LeftBehind>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LanguageShare {
    pub name: String,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OutlineReleases {
    pub events: u32,
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub typical_gap_days_all: Option<i64>,
    pub since_last_days: Option<i64>,
    pub last: Option<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LeftBehind {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub gone_share: f64,
    pub owner: RowMain,
    pub owner_last: Option<i64>,
    pub since: u32,
    pub next: Option<Knower>,
}
