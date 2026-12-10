use std::collections::{BTreeMap, HashMap};

use commitscape_core::{AuthorId, FileId, Index};
use serde::Serialize;

use crate::api::{self, Context};
use crate::presence::{Lasts, Presence};

pub const AREAS_SHOWN: usize = 12;

pub const AREA_OPENED: f64 = 0.4;

const OPENINGS: usize = 4;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HeldArea {
    pub folder: String,
    pub lines: u64,
    pub owner: Option<api::PersonRef>,
    pub owner_lines: u64,
    pub state: Option<Presence>,
}

#[derive(Default)]
struct Tally {
    lines: u64,
    by: HashMap<AuthorId, u64>,
}

/// The Areas that hold the code at HEAD, largest first and at most twelve: the top-level folders by their code lines, the largest opened into the folders inside it while it holds 40% or more of them, each with the person who is the main owner of most of its lines and their Presence.
pub fn held_areas(
    index: &Index,
    cx: &Context<'_>,
    code: &[(FileId, u32)],
    owners: &HashMap<FileId, AuthorId>,
    lasts: &Lasts,
) -> Vec<HeldArea> {
    let mut tallies: BTreeMap<Vec<u8>, Tally> = BTreeMap::new();
    for &(file, loc) in code {
        let Some(path) = index.paths.path(file) else {
            continue;
        };
        for (i, &b) in path.iter().enumerate() {
            if let (b'/', Some(dir)) = (b, path.get(..=i)) {
                let t = tallies.entry(dir.to_vec()).or_default();
                t.lines += u64::from(loc);
                if let Some(&who) = owners.get(&file) {
                    *t.by.entry(who).or_default() += u64::from(loc);
                }
            }
        }
    }
    let inside = |dir: &[u8]| -> Vec<Vec<u8>> {
        tallies
            .iter()
            .filter(|(d, t)| t.lines > 0 && super::parent_dir(d) == Some(dir))
            .map(|(d, _)| d.clone())
            .collect()
    };
    let lines_of = |d: &[u8]| tallies.get(d).map_or(0, |t| t.lines);
    let mut list = inside(&[]);
    let total: u64 = list.iter().map(|d| lines_of(d)).sum();
    for _ in 0..OPENINGS {
        let Some(big) = list.iter().max_by_key(|d| lines_of(d)).cloned() else {
            break;
        };
        if (lines_of(&big) as f64) < total as f64 * AREA_OPENED {
            break;
        }
        let within = inside(&big);
        if within.len() < 2 {
            break;
        }
        list.retain(|d| *d != big);
        list.extend(within);
    }
    list.sort_by(|a, b| lines_of(b).cmp(&lines_of(a)).then(a.cmp(b)));
    list.truncate(AREAS_SHOWN);
    list.into_iter()
        .filter_map(|d| {
            let t = tallies.get(&d)?;
            let main =
                t.by.iter()
                    .max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0)))
                    .map(|(&who, &n)| (who, n));
            Some(HeldArea {
                folder: String::from_utf8_lossy(&d).into_owned(),
                lines: t.lines,
                owner: main.map(|(who, _)| cx.person(index, who)),
                owner_lines: main.map_or(0, |(_, n)| n),
                state: main.map(|(who, _)| lasts.presence(who)),
            })
        })
        .collect()
}
