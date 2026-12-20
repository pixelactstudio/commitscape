use serde::Serialize;

pub const PATH: &str = "/api/signals";

pub const KEY: &str = "/api/signals?";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Signals {
    pub read_at: i64,
    pub scorecard: Option<Scorecard>,
    pub community: Option<CommunityStandards>,
    pub dependents: Option<Vec<PackageDependents>>,
    pub stars: Option<GrowthLine>,
    pub forks: Option<GrowthLine>,
    pub unavailable: Vec<SignalMissing>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SignalPart {
    Scorecard,
    Community,
    Dependents,
    Stars,
    Forks,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SignalMissing {
    pub part: SignalPart,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Scorecard {
    pub date: String,
    pub score: f64,
    pub commit: Option<String>,
    pub url: String,
    pub checks: Vec<ScoreCheck>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScoreCheck {
    pub name: String,
    pub score: Option<u8>,
    pub reason: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommunityStandards {
    pub health: Option<u32>,
    pub files: Vec<StandardFile>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct StandardFile {
    pub name: String,
    pub found: bool,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PackageDependents {
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    pub direct: u64,
    pub indirect: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GrowthLine {
    pub total: u64,
    pub listed: u64,
    pub sampled: bool,
    pub points: Vec<CountPoint>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CountPoint {
    pub at: i64,
    pub count: u64,
}

/// The address of a repository's result on OpenSSF Scorecard's own viewer.
pub fn scorecard_url(owner: &str, name: &str) -> String {
    format!("https://scorecard.dev/viewer/?uri=github.com/{owner}/{name}")
}

impl Signals {
    /// The Signals read at `read_at`, each part either read or said to be unavailable with why.
    pub fn of(read_at: i64) -> Signals {
        Signals {
            read_at,
            scorecard: None,
            community: None,
            dependents: None,
            stars: None,
            forks: None,
            unavailable: Vec::new(),
        }
    }

    /// Notes that a part could not be read, and why.
    pub fn lacks(&mut self, part: SignalPart, reason: impl Into<String>) {
        self.unavailable.push(SignalMissing {
            part,
            reason: reason.into(),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_not_read_says_why() {
        let mut s = Signals::of(10);
        s.lacks(SignalPart::Scorecard, "not scored");
        let v = serde_json::to_value(&s).unwrap_or_default();
        assert_eq!(
            v.pointer("/unavailable/0/part").and_then(|p| p.as_str()),
            Some("scorecard")
        );
        assert_eq!(
            v.pointer("/unavailable/0/reason").and_then(|p| p.as_str()),
            Some("not scored")
        );
        assert!(v.get("scorecard").is_some_and(|c| c.is_null()));
        assert_eq!(
            scorecard_url("acme", "rocket"),
            "https://scorecard.dev/viewer/?uri=github.com/acme/rocket"
        );
    }
}
