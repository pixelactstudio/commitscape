use commitscape_core::AuthorId;
use serde::Serialize;

use crate::analysis::Analysis;
use crate::facts::Track;

const DAY: i64 = 86_400;

const MATTERS: f64 = 0.05;
const QUIET_DAYS: i64 = 30;
const QUIET_SHOWN: usize = 3;
const GONE_DAYS: i64 = 90;
const LANGUAGE_LINES: u64 = 500;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Moment {
    FirstCommit {
        time: i64,
        author: Option<AuthorId>,
    },
    Release {
        time: i64,
        name: String,
    },
    Joined {
        time: i64,
        author: AuthorId,
    },
    Left {
        time: i64,
        author: AuthorId,
    },
    BusiestDay {
        time: i64,
        commits: u32,
    },
    Cleanup {
        time: i64,
        author: Option<AuthorId>,
        removed: u64,
    },
    Quiet {
        time: i64,
        until: i64,
    },
    LanguageShift {
        time: i64,
        from: &'static str,
        to: &'static str,
    },
}

impl Moment {
    pub fn time(&self) -> i64 {
        match self {
            Moment::FirstCommit { time, .. }
            | Moment::Release { time, .. }
            | Moment::Joined { time, .. }
            | Moment::Left { time, .. }
            | Moment::BusiestDay { time, .. }
            | Moment::Cleanup { time, .. }
            | Moment::Quiet { time, .. }
            | Moment::LanguageShift { time, .. } => *time,
        }
    }

    fn rank(&self) -> u8 {
        match self {
            Moment::FirstCommit { .. } => 0,
            Moment::Joined { .. } => 1,
            Moment::BusiestDay { .. } => 2,
            Moment::Cleanup { .. } => 3,
            Moment::Release { .. } => 4,
            Moment::LanguageShift { .. } => 5,
            Moment::Left { .. } => 6,
            Moment::Quiet { .. } => 7,
        }
    }
}

impl Analysis<'_> {
    /// The moments worth telling of the Window, oldest first: the first commit, the releases given, people who joined and left, the busiest day, the largest cleanup, the longest quiet stretches, and when the main language changed.
    pub fn timeline(&self, releases: &[(String, i64)]) -> Vec<Moment> {
        let index = self.index();
        let window = self.window();
        let (track, span) = (self.track(), self.span());
        let mut out = Vec::new();
        if span.is_empty() {
            return out;
        }
        let time = |p: usize| track.time.get(p).copied().unwrap_or(0);
        let person = |p: usize| track.who.get(p).and_then(|&w| Track::person(w));
        let in_window = |t: i64| window.from.is_none_or(|f| t >= f);

        let first = self.first_commit();
        if let Some((first, author)) = first.filter(|&(t, _)| in_window(t)) {
            out.push(Moment::FirstCommit {
                time: first,
                author,
            });
        }
        for (name, time) in releases {
            if window.from.is_none_or(|f| *time >= f) && *time <= window.to {
                out.push(Moment::Release {
                    time: *time,
                    name: name.clone(),
                });
            }
        }

        let total = span.len() as f64;
        let first_author = first.and_then(|(_, author)| author);
        for (id, m) in (0u32..).zip(&self.made().by) {
            let author = AuthorId(id);
            if m.authored == 0
                || f64::from(m.authored) < total * MATTERS
                || index.authors.is_bot(author)
            {
                continue;
            }
            let Some((joined, last)) = self.ever(author) else {
                continue;
            };
            if in_window(joined) && Some(author) != first_author {
                out.push(Moment::Joined {
                    time: joined,
                    author,
                });
            }
            if window.to - last >= GONE_DAYS * DAY {
                out.push(Moment::Left { time: last, author });
            }
        }

        let busiest = track
            .days_in(span.clone())
            .map(|(day, here)| (here.len() as u32, std::cmp::Reverse(day)))
            .max();
        if let Some((commits, std::cmp::Reverse(day))) = busiest.filter(|b| b.0 >= 2) {
            out.push(Moment::BusiestDay {
                time: self.day_start(day),
                commits,
            });
        }

        let shape = self.shape();
        let mut cleanup: Option<(u64, usize)> = None;
        let from = shape
            .cleanups
            .partition_point(|&(p, _)| (p as usize) < span.start);
        for &(p, net) in shape.cleanups.iter().skip(from) {
            if p as usize >= span.end {
                break;
            }
            if cleanup.is_none_or(|(best, _)| net > best) {
                cleanup = Some((net, p as usize));
            }
        }
        if let Some((removed, p)) = cleanup {
            out.push(Moment::Cleanup {
                time: time(p),
                author: person(p),
                removed,
            });
        }

        let spoken = shape.spoken_in(index, track, span.clone());
        let mut main: Option<&'static str> = None;
        let mut top: Option<(i64, u64, &'static str)> = None;
        let mut shift = |top: Option<(i64, u64, &'static str)>, out: &mut Vec<Moment>| {
            let Some((quarter, _, language)) = top else {
                return;
            };
            if let Some(before) = main.filter(|&m| m != language) {
                out.push(Moment::LanguageShift {
                    time: quarter_start(quarter),
                    from: before,
                    to: language,
                });
            }
            main = Some(language);
        };
        for ((quarter, language), lines) in spoken {
            if top.is_some_and(|(q, ..)| q != quarter) {
                shift(top.take(), &mut out);
            }
            let Some(name) = self
                .files()
                .language_named(language)
                .filter(|_| lines >= LANGUAGE_LINES)
            else {
                continue;
            };
            let better =
                top.is_none_or(|(_, most, best)| lines > most || (lines == most && name < best));
            if better {
                top = Some((quarter, lines, name));
            }
        }
        shift(top, &mut out);

        let times = track.time.get(span.clone()).unwrap_or_default();
        let mut gaps: Vec<(i64, i64)> = times
            .windows(2)
            .filter_map(|w| match w {
                [a, b] if b - a >= QUIET_DAYS * DAY => Some((*a, *b)),
                _ => None,
            })
            .collect();
        gaps.sort_by_key(|&(a, b)| std::cmp::Reverse(b - a));
        for &(time, until) in gaps.iter().take(QUIET_SHOWN) {
            out.push(Moment::Quiet { time, until });
        }

        out.sort_by_key(|m| (m.time(), m.rank()));
        out
    }

    fn first_commit(&self) -> Option<(i64, Option<AuthorId>)> {
        let track = self.track();
        let on = track.at.first().copied().zip(track.who.first().copied());
        let first = match (on, track.off.first().copied()) {
            (Some(a), Some(b)) => a.min(b),
            (a, b) => a.or(b)?,
        };
        let commit = self.index().commits.get(first.0 as usize)?;
        (commit.time <= self.window().to).then_some((commit.time, Track::person(first.1)))
    }

    fn ever(&self, author: AuthorId) -> Option<(i64, i64)> {
        let (index, track, to) = (self.index(), self.track(), self.window().to);
        let theirs = self.by_author().within(author.idx(), &self.until());
        let time = |p: &u32| track.time.get(*p as usize).copied();
        let on = theirs
            .first()
            .and_then(time)
            .zip(theirs.last().and_then(time));
        track
            .off
            .iter()
            .filter(|&&(_, who)| who == author.0)
            .filter_map(|&(at, _)| index.commits.get(at as usize))
            .map(|c| c.time)
            .filter(|&t| t <= to)
            .fold(on, |ever, t| match ever {
                Some((first, last)) => Some((first.min(t), last.max(t))),
                None => Some((t, t)),
            })
    }
}

fn quarter_start(quarter: i64) -> i64 {
    let year = quarter.div_euclid(4);
    let month = quarter.rem_euclid(4) * 3 + 1;
    commitscape_core::parse_iso8601(&format!("{year:04}-{month:02}-01T00:00:00Z")).unwrap_or(0)
}
