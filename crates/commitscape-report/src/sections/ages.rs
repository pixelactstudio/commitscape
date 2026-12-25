use std::collections::BTreeMap;
use std::sync::Arc;

use commitscape_core::{FileId, Month};
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::DAY;
use super::places::Places;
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
    pub median_days: Option<u64>,
    pub lines: Vec<u64>,
    pub months: Vec<i64>,
    pub month_lines: Vec<u64>,
    pub folders: Vec<FolderAge>,
    pub more: Option<MoreAges>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderAge {
    pub path: String,
    pub total: u64,
    pub before_year: u64,
    pub median_days: Option<u64>,
    pub lines: Vec<u64>,
    pub month_lines: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MoreAges {
    pub folders: u32,
    pub total: u64,
    pub before_year: u64,
    pub median_days: Option<u64>,
    pub lines: Vec<u64>,
    pub month_lines: Vec<u64>,
}

const YEAR: i64 = 365 * DAY;

/// A repository whose oldest line is younger than this is told month by month.
const YOUNG: i64 = 3 * YEAR;

/// Lines by the day they were written, and how many of them are older than a year.
#[derive(Default, Clone)]
struct Written {
    days: QuickMap<i64, u64>,
    before_year: u64,
}

/// The same lines in order of their days, with those of each month and year.
#[derive(Default)]
struct Aged {
    days: Vec<(i64, u64)>,
    months: BTreeMap<i64, u64>,
    years: BTreeMap<i32, u64>,
    before_year: u64,
}

impl Aged {
    fn of<'w>(all: impl Iterator<Item = &'w Written> + Clone) -> Aged {
        let mut days: Vec<(i64, u64)> = all
            .clone()
            .flat_map(|w| w.days.iter().map(|(&day, &lines)| (day, lines)))
            .collect();
        days.sort_unstable();
        days.dedup_by(|next, kept| {
            let same = next.0 == kept.0;
            if same {
                kept.1 += next.1;
            }
            same
        });
        let mut out = Aged {
            before_year: all.map(|w| w.before_year).sum(),
            ..Aged::default()
        };
        for &(day, lines) in &days {
            let month = Month::of(day * DAY);
            *out.months.entry(month.0).or_default() += lines;
            *out.years.entry(month.year() as i32).or_default() += lines;
        }
        out.days = days;
        out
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

    /// How old the middle line is, in days at the anchor: half of the lines are older, half newer.
    fn median(&self, anchor: i64) -> Option<u64> {
        let total = self.total();
        if total == 0 {
            return None;
        }
        let mut held = 0u64;
        for &(day, lines) in &self.days {
            held += lines;
            if held * 2 >= total {
                return Some((anchor.div_euclid(DAY) - day).max(0) as u64);
            }
        }
        None
    }
}

/// Adds up lines by the year (or month) they were written, for the whole repository and for each of the places its work is told in.
pub struct AgesCounter {
    places: Places,
    dirs: Arc<Dirs>,
    group_of: Vec<u32>,
    anchor: i64,
    first: i64,
    groups: Vec<Written>,
    nowhere: Written,
}

impl AgesCounter {
    pub fn new(a: &Analysis<'_>) -> AgesCounter {
        let places = Places::of(a);
        AgesCounter {
            dirs: Dirs::of(a),
            group_of: places.groups.numbers(),
            groups: vec![Written::default(); places.groups.list.len()],
            places,
            anchor: a.window().to,
            first: a.window_commits().next().map_or(i64::MIN, |c| c.time),
            nowhere: Written::default(),
        }
    }

    pub fn add(&mut self, file: FileId, written: i64, lines: u64) {
        if lines == 0 {
            return;
        }
        let written = written.max(self.first);
        let folder = self.dirs.of_file(file).map(|d| d as usize);
        let group = folder
            .and_then(|d| self.group_of.get(d))
            .and_then(|&g| self.groups.get_mut(g as usize))
            .unwrap_or(&mut self.nowhere);
        *group.days.entry(written.div_euclid(DAY)).or_default() += lines;
        if written < self.anchor - YEAR {
            group.before_year += lines;
        }
    }

    pub fn done(self, by: AgesBy) -> Ages {
        let whole = Aged::of(self.groups.iter().chain([&self.nowhere]));
        let (folders, more) = self
            .groups
            .split_at(self.places.count.min(self.groups.len()));
        let folders: Vec<Aged> = folders.iter().map(|w| Aged::of([w].into_iter())).collect();
        let more = Aged::of(more.iter());
        let first = whole.years.keys().next().copied();
        let last = whole.years.keys().next_back().copied();
        let now = Month::of(self.anchor).year() as i32;
        let years: Vec<i32> = match (first, last) {
            (Some(first), Some(last)) => (first..=last.max(now)).collect(),
            _ => Vec::new(),
        };
        let months: Vec<i64> = match whole.months.keys().next() {
            Some(&oldest) if self.anchor - Month(oldest).start() < YOUNG => {
                let newest = Month::of(self.anchor).0.max(oldest);
                (oldest..=newest).map(|m| Month(m).start()).collect()
            }
            _ => Vec::new(),
        };
        let first_month = months.first().map_or(0, |&t| Month::of(t).0);
        let months_of = |aged: &Aged| -> Vec<u64> {
            if months.is_empty() {
                return Vec::new();
            }
            (first_month..first_month + months.len() as i64)
                .map(|m| aged.months.get(&m).copied().unwrap_or(0))
                .collect()
        };
        let anchor = self.anchor;
        Ages {
            by,
            at: anchor,
            place: String::new(),
            total: whole.total(),
            before_year: whole.before_year,
            median_days: whole.median(anchor),
            lines: whole.along(&years),
            month_lines: months_of(&whole),
            folders: self
                .places
                .groups
                .list
                .iter()
                .zip(&folders)
                .map(|(g, f)| FolderAge {
                    path: g.name(),
                    total: f.total(),
                    before_year: f.before_year,
                    median_days: f.median(anchor),
                    lines: f.along(&years),
                    month_lines: months_of(f),
                })
                .collect(),
            more: (self.places.rest > 0).then(|| MoreAges {
                folders: self.places.rest,
                total: more.total(),
                before_year: more.before_year,
                median_days: more.median(anchor),
                lines: more.along(&years),
                month_lines: months_of(&more),
            }),
            months,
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

    use commitscape_metrics::Options;

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, DAY};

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
        assert_eq!(ages.median_days, Some(900));
        assert_eq!(ages.months.len(), ages.month_lines.len());
        assert_eq!(ages.month_lines.iter().sum::<u64>(), 100);
        assert_eq!(ages.month_lines.first().copied(), Some(70));
        assert_eq!(ages.month_lines.last().copied(), Some(0));
        assert_eq!(ages.month_lines.iter().rev().nth(1).copied(), Some(10));
        assert_eq!(ages.folders[0].month_lines.iter().sum::<u64>(), 50);
        assert_eq!(ages.folders[0].median_days, Some(900));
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
        assert_eq!((ages.median_days, ages.months.len()), (None, 0));
    }

    #[test]
    fn no_line_is_older_than_the_repository() {
        let index = Script::new()
            .commit(300, ANN, &["src/a.rs"])
            .lines("src/a.rs", 30)
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let mut counter = AgesCounter::new(&a);
        counter.add(FileId(0), ANCHOR - 900 * DAY, 30);
        let ages = counter.done(AgesBy::Lines);
        assert_eq!(ages.before_year, 0);
        assert_eq!(ages.median_days, Some(300));
        assert_eq!(ages.months.len(), 11);
    }

    #[test]
    fn code_older_than_three_years_is_told_by_the_year_alone() {
        let index = Script::new()
            .commit(1500, ANN, &["src/old.rs"])
            .commit(5, ANN, &["src/new.rs"])
            .lines("src/old.rs", 30)
            .lines("src/new.rs", 20)
            .index();
        let ages = Ages::of(&scripted::input(&index, &[]));
        assert!(ages.months.is_empty() && ages.month_lines.is_empty());
        assert_eq!(ages.median_days, Some(1500));
    }
}
