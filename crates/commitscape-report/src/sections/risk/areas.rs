use commitscape_metrics::facts::NONE;
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::Analysis;
use serde::Serialize;

use super::summary::{Code, MainOwners};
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

/// The folders, by their nodes in the Tree, that hold the code at HEAD, largest first and at most twelve: the top-level ones, the largest opened into those inside it while it holds 40% or more of the code.
fn shown(a: &Analysis<'_>, code: &Code) -> Vec<u32> {
    let (index, tree) = (a.index(), a.tree());
    let lines = |n: u32| code.under.get(n as usize).copied().unwrap_or(0);
    let path = |n: u32| tree.path(index, n);
    let inside = |n: u32| -> Vec<u32> {
        let folders = tree.children(n).iter().copied();
        let mut held: Vec<u32> = folders
            .filter(|&c| tree.is_folder(c) && lines(c) > 0)
            .collect();
        held.sort_unstable_by(|&x, &y| path(x).cmp(path(y)));
        held
    };
    let mut list = inside(0);
    let total: u64 = list.iter().map(|&n| lines(n)).sum();
    for _ in 0..OPENINGS {
        let Some(big) = list.iter().copied().max_by_key(|&n| lines(n)) else {
            break;
        };
        if (lines(big) as f64) < total as f64 * AREA_OPENED {
            break;
        }
        let within = inside(big);
        if within.len() < 2 {
            break;
        }
        list.retain(|&n| n != big);
        list.extend(within);
    }
    list.sort_unstable_by(|&x, &y| lines(y).cmp(&lines(x)).then_with(|| path(x).cmp(path(y))));
    list.truncate(AREAS_SHOWN);
    list
}

/// The Areas that hold the code at HEAD, largest first and at most twelve: the top-level folders by their code lines, the largest opened into the folders inside it while it holds 40% or more of them, each with the person who is the main owner of most of its lines and their Presence.
pub fn held_areas(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    code: &Code,
    owners: &MainOwners,
    lasts: &Lasts,
) -> Vec<HeldArea> {
    let (index, tree) = (a.index(), a.tree());
    let list = shown(a, code);
    let mut place = vec![NONE; tree.len()];
    for (n, &node) in (0u32..).zip(&list) {
        if let Some(slot) = place.get_mut(node as usize) {
            *slot = n;
        }
    }
    for node in 1..tree.len() {
        let above = tree
            .parent_of(node as u32)
            .and_then(|p| place.get(p as usize).copied());
        if let (Some(slot), Some(above)) = (place.get_mut(node), above) {
            if *slot == NONE {
                *slot = above;
            }
        }
    }
    let mut held: Vec<QuickMap<u32, u64>> = vec![QuickMap::default(); list.len()];
    for &(file, loc) in &code.files {
        let area = tree
            .folder_of(file)
            .and_then(|n| place.get(n as usize).copied())
            .and_then(|n| held.get_mut(n as usize));
        if let (Some(area), Some(who)) = (area, owners.who(file)) {
            *area.entry(who.0).or_default() += u64::from(loc);
        }
    }
    list.iter()
        .zip(held)
        .map(|(&node, by)| {
            let main = by
                .into_iter()
                .max_by_key(|&(who, lines)| (lines, std::cmp::Reverse(who)))
                .map(|(who, lines)| (commitscape_core::AuthorId(who), lines));
            HeldArea {
                folder: String::from_utf8_lossy(tree.path(index, node)).into_owned(),
                lines: code.under.get(node as usize).copied().unwrap_or(0),
                owner: main.map(|(who, _)| cx.person(index, who)),
                owner_lines: main.map_or(0, |(_, lines)| lines),
                state: main.map(|(who, _)| lasts.presence(who)),
            }
        })
        .collect()
}
