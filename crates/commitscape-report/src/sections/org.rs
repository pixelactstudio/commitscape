use commitscape_metrics::{Analysis, Span};
use serde::Serialize;

use super::{Held, Input};
use crate::api;
use crate::sections::vitals::Vitals;

pub const PEOPLE_WINDOW: Span = Span::Quarter;

pub const PEOPLE_MAX: usize = 50;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Org {
    pub owner: String,
    pub read_at: i64,
    pub rows: Vec<OrgRow>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OrgRow {
    pub name: String,
    pub remote: Option<String>,
    pub private: Option<bool>,
    pub archived: Option<bool>,
    pub pushed_at: Option<i64>,
    pub built: bool,
    pub vitals: Option<Vitals>,
    pub people: Vec<api::PersonCommits>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub elephant: Option<u32>,
}

/// The people of `/api/people?window=90d`, as Org rows hold them: each with their commits, the first fifty.
pub fn people(input: &Input<'_>, held: &impl Held) -> Vec<api::PersonCommits> {
    let label = PEOPLE_WINDOW.label();
    let a = Analysis::on(
        input.index,
        input.mainline,
        PEOPLE_WINDOW.window(input.anchor),
        input.options,
    );
    let cx = input.context(label);
    api::People::of(&a, &cx, &held.shared(&a))
        .people
        .into_iter()
        .take(PEOPLE_MAX)
        .map(|p| api::PersonCommits {
            person: p.person,
            commits: p.commits,
        })
        .collect()
}
