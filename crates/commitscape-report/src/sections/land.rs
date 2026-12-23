use serde::Serialize;

use super::ground::LandFile;
use crate::api::PersonRef;

pub const PATH: &str = "/api/land";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Land {
    pub window: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
    pub land: Vec<LandFile>,
    pub rest: Vec<LandRest>,
    pub people: Vec<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LandRest {
    pub folder: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
}
