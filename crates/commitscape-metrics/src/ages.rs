use commitscape_core::FileId;
use serde::Serialize;

use crate::analysis::{top, Analysis};
use crate::facts::{quarter_of, NONE};
use crate::quick::QuickMap;

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Age {
    Week,
    Month,
    Quarter,
    Year,
    Older,
}

impl Age {
    pub const EVERY: [Age; 5] = [Age::Week, Age::Month, Age::Quarter, Age::Year, Age::Older];

    pub fn of_days(days: i64) -> Age {
        match days {
            ..7 => Age::Week,
            7..30 => Age::Month,
            30..90 => Age::Quarter,
            90..365 => Age::Year,
            _ => Age::Older,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Age::Week => "under a week",
            Age::Month => "under a month",
            Age::Quarter => "under 3 months",
            Age::Year => "under a year",
            Age::Older => "a year or more",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct AgeCount {
    pub age: Age,
    pub files: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct StaleFile {
    pub file: FileId,
    pub last_touched: i64,
    pub days: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Staleness {
    pub buckets: Vec<AgeCount>,
    pub files: Vec<StaleFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct QuarterAge {
    pub year: i64,
    pub quarter: u32,
    pub lines: u64,
    pub files: u32,
}

struct CodeAge(Vec<QuarterAge>);

impl Analysis<'_> {
    pub fn staleness(&self) -> Staleness {
        let mut files: Vec<StaleFile> = self.stale().collect();
        let mut buckets: Vec<AgeCount> = Age::EVERY
            .iter()
            .map(|&age| AgeCount { age, files: 0 })
            .collect();
        for f in &files {
            if let Some(b) = buckets.iter_mut().find(|b| b.age == Age::of_days(f.days)) {
                b.files += 1;
            }
        }
        let order = self.order();
        let rank = |f: FileId| order.rank.get(f.idx()).copied().unwrap_or(NONE);
        top(&mut files, |a, b| {
            b.days
                .cmp(&a.days)
                .then_with(|| rank(a.file).cmp(&rank(b.file)))
        });
        Staleness { buckets, files }
    }

    /// The ranked file untouched for the most days, the first by path among equals.
    pub fn stalest(&self) -> Option<StaleFile> {
        self.stale().min_by(|a, b| self.stalest_first(a, b))
    }

    fn stale(&self) -> impl Iterator<Item = StaleFile> + '_ {
        let anchor = self.window().to;
        self.ranked().filter_map(move |h| {
            let history = self.history_of(h.file)?;
            Some(StaleFile {
                file: h.file,
                last_touched: history.last_touched,
                days: ((anchor - history.last_touched) / DAY).max(0),
            })
        })
    }

    fn stalest_first(&self, a: &StaleFile, b: &StaleFile) -> std::cmp::Ordering {
        b.days
            .cmp(&a.days)
            .then_with(|| self.by_path(a.file, b.file))
    }

    pub fn code_age(&self) -> Vec<QuarterAge> {
        self.facts()
            .keep(|| CodeAge(self.count_code_age()))
            .0
            .clone()
    }

    fn count_code_age(&self) -> Vec<QuarterAge> {
        let mut quarters: QuickMap<i64, (u64, u32)> = QuickMap::default();
        for h in self.code() {
            if let Some(history) = self.history_of(h.file) {
                let entry = quarters.entry(quarter_of(history.first_seen)).or_default();
                entry.0 += u64::from(h.loc);
                entry.1 += 1;
            }
        }
        let mut quarters: Vec<(i64, (u64, u32))> = quarters.into_iter().collect();
        quarters.sort_unstable();
        quarters
            .into_iter()
            .map(|(quarter, (lines, files))| QuarterAge {
                year: quarter.div_euclid(4),
                quarter: quarter.rem_euclid(4) as u32 + 1,
                lines,
                files,
            })
            .collect()
    }
}
