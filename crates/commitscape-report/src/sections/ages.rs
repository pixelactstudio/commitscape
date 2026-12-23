use std::collections::{BTreeMap, HashSet};

use commitscape_core::{FileId, Month};
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::ground::{TopFolders, DAY};
use super::landscape::HILLS;
use super::Input;

pub const PATH: &str = "/api/ages";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum AgesBy {
    Lines,
    Files,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Ages {
    pub by: AgesBy,
    pub at: i64,
    pub place: String,
    pub years: Vec<i32>,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
    pub folders: Vec<FolderAge>,
    pub more: Option<MoreAges>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderAge {
    pub path: String,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MoreAges {
    pub folders: u32,
    pub total: u64,
    pub before_year: u64,
    pub lines: Vec<u64>,
}

const YEAR: i64 = 365 * DAY;

#[derive(Default)]
struct Aged {
    years: BTreeMap<i32, u64>,
    before_year: u64,
}

impl Aged {
    fn add(&mut self, written: i64, lines: u64, anchor: i64) {
        *self
            .years
            .entry(Month::of(written).year() as i32)
            .or_default() += lines;
        if written < anchor - YEAR {
            self.before_year += lines;
        }
    }

    fn along(&self, years: &[i32]) -> Vec<u64> {
        years
            .iter()
            .map(|y| self.years.get(y).copied().unwrap_or(0))
            .collect()
    }

    fn total(&self) -> u64 {
        self.years.values().sum()
    }
}

/// Adds up lines by the year they were written, for the whole repository and for each of its Top folders.
pub struct AgesCounter {
    tops: TopFolders,
    anchor: i64,
    whole: Aged,
    folders: Vec<Aged>,
    more: Aged,
}

impl AgesCounter {
    pub fn new(a: &Analysis<'_>) -> AgesCounter {
        let tops = TopFolders::of(a, &HashSet::new());
        let count = tops.groups.list.len();
        let shown = if count > HILLS + 1 { HILLS } else { count };
        AgesCounter {
            tops,
            anchor: a.window().to,
            whole: Aged::default(),
            folders: (0..shown).map(|_| Aged::default()).collect(),
            more: Aged::default(),
        }
    }

    pub fn add(&mut self, file: FileId, written: i64, lines: u64) {
        if lines == 0 {
            return;
        }
        self.whole.add(written, lines, self.anchor);
        if let Some(g) = self.tops.groups.of(file).next() {
            match self.folders.get_mut(g) {
                Some(f) => f.add(written, lines, self.anchor),
                None => self.more.add(written, lines, self.anchor),
            }
        }
    }

    pub fn done(self, by: AgesBy) -> Ages {
        let first = self.whole.years.keys().next().copied();
        let last = self.whole.years.keys().next_back().copied();
        let now = Month::of(self.anchor).year() as i32;
        let years: Vec<i32> = match (first, last) {
            (Some(first), Some(last)) => (first..=last.max(now)).collect(),
            _ => Vec::new(),
        };
        let left = self.tops.groups.list.len() - self.folders.len();
        Ages {
            by,
            at: self.anchor,
            place: self.tops.place(),
            total: self.whole.total(),
            before_year: self.whole.before_year,
            lines: self.whole.along(&years),
            folders: self
                .tops
                .groups
                .list
                .iter()
                .zip(&self.folders)
                .map(|(g, f)| FolderAge {
                    path: g.name(),
                    total: f.total(),
                    before_year: f.before_year,
                    lines: f.along(&years),
                })
                .collect(),
            more: (left > 0).then(|| MoreAges {
                folders: left as u32,
                total: self.more.total(),
                before_year: self.more.before_year,
                lines: self.more.along(&years),
            }),
            years,
        }
    }
}

impl Ages {
    /// The code lines at HEAD by the year each file first appeared, for the whole repository and its Top folders, with those older than 365 days: Code Age, as a pack can tell it.
    pub fn of(input: &Input<'_>) -> Ages {
        let a = Analysis::on(
            input.index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let mut counter = AgesCounter::new(&a);
        for h in input.index.head.iter().filter(|h| h.class.is_code()) {
            if let Some(history) = a.history_of(h.file) {
                counter.add(h.file, history.first_seen, u64::from(h.loc));
            }
        }
        counter.done(AgesBy::Files)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN};

    #[test]
    fn a_files_lines_count_for_the_year_it_first_appeared() {
        let index = Script::new()
            .commit(900, ANN, &["src/old.rs", "lib/old.rs"])
            .commit(100, ANN, &["src/new.rs", "src/old.rs"])
            .commit(5, ANN, &["main.rs", "README.md"])
            .lines("src/old.rs", 30)
            .lines("src/new.rs", 20)
            .lines("lib/old.rs", 40)
            .lines("main.rs", 10)
            .lines("README.md", 99)
            .index();
        let ages = Ages::of(&scripted::input(&index, &[]));
        assert_eq!(ages.by, AgesBy::Files);
        assert_eq!(ages.at, ANCHOR);
        assert_eq!(ages.years, [2023, 2024, 2025]);
        assert_eq!(ages.lines, [70, 0, 30]);
        assert_eq!((ages.total, ages.before_year), (100, 70));
        let src = &ages.folders[0];
        assert_eq!((src.path.as_str(), src.total), ("src/", 50));
        assert_eq!(src.lines, [30, 0, 20]);
        assert_eq!(src.before_year, 30);
        assert_eq!(ages.folders[1].lines, [40, 0, 0]);
        assert_eq!(ages.more, None);
    }

    #[test]
    fn no_code_is_no_year() {
        let index = Script::new().index();
        let ages = Ages::of(&scripted::input(&index, &[]));
        assert_eq!(
            (ages.total, ages.years.len(), ages.folders.len()),
            (0, 0, 0)
        );
    }
}
