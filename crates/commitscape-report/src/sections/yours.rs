use serde::Serialize;

use super::risk::Periods;
use crate::api::PersonRef;
use crate::presence::Presence;

pub const PATH: &str = "/api/yours";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Yours {
    pub window: String,
    pub person: PersonRef,
    pub state: Presence,
    pub first_day: i64,
    pub periods: Periods,
    pub commits: u32,
    pub share: f64,
    pub counts: Vec<u32>,
    pub folders: Vec<YoursFolder>,
    pub more: Option<YoursMore>,
    pub releases: Vec<YoursRelease>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursFolder {
    pub path: String,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursMore {
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursRelease {
    pub tag: String,
    pub commits: u32,
}
