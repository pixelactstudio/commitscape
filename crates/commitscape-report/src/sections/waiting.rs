use serde::Serialize;

pub const PATH: &str = "/api/waiting";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WaitingDays {
    pub window: String,
    pub first_day: i64,
    pub counts: Vec<u32>,
    pub most: u32,
    pub now: u32,
    pub oldest: Option<i64>,
    pub releases: Vec<Shipped>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Shipped {
    pub tag: String,
    pub time: i64,
    pub day: i64,
    pub commits: u32,
    pub days_since: Option<u32>,
}
