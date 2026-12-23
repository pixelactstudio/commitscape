use serde::Serialize;

pub const PATH: &str = "/api/signs";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Signs {
    pub points: Vec<SignPoint>,
    pub before: Option<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SignPoint {
    pub at: i64,
    pub commits: u32,
    pub people: u32,
    pub release_gap_days: Option<i64>,
    pub bus_factor: Option<u32>,
    pub without_active: Option<f64>,
}
