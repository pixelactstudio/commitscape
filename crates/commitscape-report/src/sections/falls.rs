use serde::Serialize;

use super::ground::{Knower, LandFile};
use super::risk::Periods;
use crate::api::PersonRef;
use crate::presence::Presence;

pub const PATH: &str = "/api/falls";

pub const PARTS_PATH: &str = "/api/person/parts";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Falls {
    pub lines: u64,
    pub nobody: u64,
    pub folders: Vec<FallFolder>,
    pub people: Vec<Fall>,
    pub people_total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FallFolder {
    pub path: String,
    pub lines: u64,
    pub nobody: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Fall {
    pub person: PersonRef,
    pub lines: u64,
    pub files: u32,
    pub share: f64,
    pub nobody_after: f64,
    pub by_folder: Vec<u64>,
    pub parts: Vec<Part>,
    pub parts_total: u32,
    pub lost: Vec<LostFile>,
    pub next: Option<NextMost>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Part {
    pub folder: String,
    pub lines: u64,
    pub held: u64,
    pub files: u32,
    pub commits: u32,
    pub theirs: u32,
    pub share: f64,
    pub next: Option<Knower>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LostFile {
    pub path: String,
    pub lines: u32,
    pub next: Option<Knower>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NextMost {
    pub person: PersonRef,
    pub parts: u32,
    pub lines: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonParts {
    pub window: String,
    pub person: PersonRef,
    pub state: Presence,
    pub first: Option<i64>,
    pub last: Option<i64>,
    pub commits: u32,
    pub in_window: u32,
    pub share: f64,
    pub files: u32,
    pub files_all: u32,
    pub lines: u64,
    pub lines_all: u64,
    pub periods: Periods,
    pub counts: Vec<u32>,
    pub everybody: Vec<u32>,
    pub lately: Lately,
    pub parts: Vec<PartLand>,
    pub parts_total: u32,
    pub next: Option<NextMost>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Lately {
    pub days: u32,
    pub commits: u32,
    pub of: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PartLand {
    pub part: Part,
    pub land: Vec<LandFile>,
    pub land_total: u32,
}
