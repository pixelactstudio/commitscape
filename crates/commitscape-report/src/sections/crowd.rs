use serde::Serialize;

use super::releases::RowArea;
use crate::api::PersonRef;
use crate::presence::Presence;

pub const PATH: &str = "/api/crowd";

pub const LIVES_PATH: &str = "/api/lives";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Crowd {
    pub window: String,
    pub people: u32,
    pub active: u32,
    pub quiet: u32,
    pub gone: u32,
    pub window_people: u32,
    pub window_commits: u32,
    pub weeks_start: i64,
    pub weeks: u32,
    pub lives: Vec<Life>,
    pub busiest: Vec<u32>,
    pub by_state: ByState,
    pub rest: Option<CrowdRest>,
    pub years: Vec<YearOfPeople>,
    pub month_starts: Vec<i64>,
    pub month_people: Vec<u32>,
    pub cohorts: Vec<Cohort>,
    pub bands: Vec<PeopleBand>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Life {
    pub person: PersonRef,
    pub state: Presence,
    pub first: i64,
    pub last: i64,
    pub commits: u32,
    pub in_window: u32,
    pub share: f64,
    pub from: u32,
    pub counts: Vec<u32>,
    pub folders: Vec<RowArea>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ByState {
    pub active: Vec<u32>,
    pub quiet: Vec<u32>,
    pub gone: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CrowdRest {
    pub people: u32,
    pub least: u32,
    pub most: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YearOfPeople {
    pub year: i32,
    pub joined: u32,
    pub left: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Cohort {
    pub year: i32,
    pub came: u32,
    pub here: u32,
    pub from: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PeopleBand {
    pub from: u32,
    pub to: Option<u32>,
    pub people: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Lives {
    pub window: String,
    pub weeks_start: i64,
    pub weeks: u32,
    pub lives: Vec<Life>,
}
