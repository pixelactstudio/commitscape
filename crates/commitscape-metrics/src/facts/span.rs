use std::ops::Range;

use commitscape_core::{AuthorId, Index};

use super::track::Track;
use crate::spread::{spans_of, spread};

pub(super) const PIECE: usize = 40_000;

/// What one author did in a span: the commits they made and those they co-authored, the days with one of either, the first and the last of either, and the last they made.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Making {
    pub authored: u32,
    pub helped: u32,
    pub days: u32,
    pub first: i64,
    pub last: i64,
    pub last_authored: i64,
}

/// What each author did in a span of commits, by AuthorId, Bots included; with the commits people made in it, how many people made them, and how many made or co-authored one.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Made {
    pub by: Vec<Making>,
    pub commits: u32,
    pub people: u32,
    pub everyone: u32,
}

impl Making {
    fn seen(&mut self, time: i64) {
        if self.authored + self.helped == 0 {
            self.first = time;
            self.last = time;
        } else {
            self.first = self.first.min(time);
            self.last = self.last.max(time);
        }
    }

    fn join(&mut self, later: &Making) {
        if later.authored + later.helped == 0 {
            return;
        }
        self.seen(later.first);
        self.last = self.last.max(later.last);
        if later.authored > 0 {
            self.last_authored = later.last_authored;
        }
        self.authored += later.authored;
        self.helped += later.helped;
        self.days += later.days;
    }
}

impl Made {
    /// What each author did in a span, counted in pieces of whole days, none much shorter than `least` commits.
    pub fn of(index: &Index, track: &Track, span: &Range<usize>, least: usize) -> Made {
        let mut parts = spread(track.whole_days(span, least), |days| {
            making(index, track, days)
        })
        .into_iter();
        let mut by = parts
            .next()
            .unwrap_or_else(|| vec![Making::default(); index.authors.len()]);
        for part in parts {
            for (m, later) in by.iter_mut().zip(&part) {
                m.join(later);
            }
        }
        let mut out = Made {
            by,
            ..Made::default()
        };
        for (id, m) in (0u32..).zip(&out.by) {
            if m.authored + m.helped == 0 || index.authors.is_bot(AuthorId(id)) {
                continue;
            }
            out.commits += m.authored;
            out.people += u32::from(m.authored > 0);
            out.everyone += 1;
        }
        out
    }

    pub fn get(&self, author: AuthorId) -> Making {
        self.by.get(author.idx()).copied().unwrap_or_default()
    }
}

fn making(index: &Index, track: &Track, span: Range<usize>) -> Vec<Making> {
    let mut by = vec![Making::default(); index.authors.len()];
    let mut on: Vec<u32> = vec![0; by.len()];
    let mut helped = track.co_in(&span);
    for (n, (_, here)) in (1u32..).zip(track.days_in(span)) {
        let makers = track.who.get(here.clone()).unwrap_or_default();
        let times = track.time.get(here.clone()).unwrap_or_default();
        for (&who, &time) in makers.iter().zip(times) {
            let Some(author) = Track::author(who) else {
                continue;
            };
            if let Some(m) = by.get_mut(author.idx()) {
                m.seen(time);
                m.authored += 1;
                m.last_authored = time;
                m.days += first_on(&mut on, author.0, n);
            }
        }
        let today = helped.partition_point(|&(p, _)| (p as usize) < here.end);
        let (now, later) = helped.split_at(today);
        for &(p, person) in now {
            let time = track.time.get(p as usize).copied().unwrap_or(0);
            if let Some(m) = by.get_mut(person as usize) {
                m.seen(time);
                m.helped += 1;
                m.days += first_on(&mut on, person, n);
            }
        }
        helped = later;
    }
    by
}

fn first_on(on: &mut [u32], author: u32, day: u32) -> u32 {
    match on.get_mut(author as usize) {
        Some(last) if *last != day => {
            *last = day;
            1
        }
        _ => 0,
    }
}

/// How many counted commits of a span changed each file, by FileId: only those people made when `people` holds.
pub fn churn_in(index: &Index, track: &Track, span: &Range<usize>, people: bool) -> Vec<u32> {
    let parts = spread(spans_of(span, PIECE), |span| {
        let mut out = vec![0u32; index.paths.len()];
        for at in span {
            let theirs = || {
                track
                    .who
                    .get(at)
                    .is_some_and(|&w| Track::person(w).is_some())
            };
            if !track.is_counted(at) || (people && !theirs()) {
                continue;
            }
            for change in track.changes(index, at) {
                if let Some(n) = out.get_mut(change.file.idx()) {
                    *n += 1;
                }
            }
        }
        out
    });
    let mut parts = parts.into_iter();
    let mut all = parts.next().unwrap_or_default();
    for part in parts {
        for (n, own) in all.iter_mut().zip(part) {
            *n += own;
        }
    }
    all
}
