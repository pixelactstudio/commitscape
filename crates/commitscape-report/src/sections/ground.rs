use serde::Serialize;

use crate::api::PersonRef;
use crate::presence::Presence;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Counted {
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Knower {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RowMain {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
    pub state: Presence,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LandFile {
    pub path: String,
    pub lines: u32,
    pub commits: u32,
    pub person: Option<u32>,
    pub state: Option<Presence>,
}
