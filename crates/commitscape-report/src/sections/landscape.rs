use serde::Serialize;

use super::releases::RowArea;
use super::risk::Periods;
use crate::api::{PersonRef, Release};
use crate::presence::Presence;

pub const PATH: &str = "/api/landscape";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Landscape {
    pub window: String,
    pub from: i64,
    pub to: i64,
    pub first_day: i64,
    pub periods: Periods,
    pub now: Numbers,
    pub before: Option<Numbers>,
    pub hills: Hills,
    pub river: River,
    pub releases: Vec<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Numbers {
    pub commits: u32,
    pub people: u32,
    pub first_time: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Hills {
    pub place: String,
    pub folders: u32,
    pub commits: u32,
    pub most: u32,
    pub rows: Vec<Hill>,
    pub more: Option<MoreHills>,
    pub elsewhere: u32,
    pub passed: Option<Passed>,
    pub busiest: Option<Busiest>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Hill {
    pub path: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MoreHills {
    pub folders: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Passed {
    pub folder: String,
    pub other: String,
    pub month: i64,
    pub months: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Busiest {
    pub folders: Vec<String>,
    pub commits: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct River {
    pub commits: u32,
    pub people: u32,
    pub most: u32,
    pub bus_factor: u32,
    pub held: u32,
    pub rows: Vec<Stream>,
    pub others: Option<OtherStreams>,
    pub bands: Vec<CommitBand>,
    pub led: Vec<LedMonth>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Stream {
    pub person: PersonRef,
    pub state: Presence,
    pub commits: u32,
    pub share: f64,
    pub counts: Vec<u32>,
    pub folders: Vec<RowArea>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OtherStreams {
    pub people: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitBand {
    pub from: u32,
    pub to: Option<u32>,
    pub people: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LedMonth {
    pub start: i64,
    pub person: Option<PersonRef>,
    pub commits: u32,
    pub of: u32,
}
