use commitscape_core::FileId;
use commitscape_metrics::facts::Track;
use commitscape_metrics::{Analysis, DirectoryOwnership, Window};
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::{next_of, ratio, Knower, RowMain, DAY};
use super::landscape::{firsts, makers, Numbers};
use super::releases::{by_day_and_version, rhythm_of, rhythm_tags};
use super::risk::{self, summary, Code, MainOwners};
use super::waiting::Shipping;
use super::{Held, Input};
use crate::api::{Context, PersonCommits, PersonRef, Release};
use crate::over_time::Step;
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/outline";

pub const WEEKS: i64 = 156;

pub const YEAR_PEOPLE: usize = 40;

pub const MAINTAINERS: usize = 12;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Outline {
    pub anchor: i64,
    pub first_commit: Option<i64>,
    pub last_commit: Option<i64>,
    pub last_by: Option<PersonRef>,
    pub commits: u32,
    pub people: u32,
    pub files: u32,
    pub folders: u32,
    pub code_lines: u64,
    pub language: Option<LanguageShare>,
    pub maintainers: Vec<PersonRef>,
    pub maintainers_total: u32,
    pub year: Numbers,
    pub year_before: Numbers,
    pub bus_factor: Option<u32>,
    pub bus_factor_before: Option<u32>,
    pub year_people: Vec<PersonCommits>,
    pub most: Option<RowMain>,
    pub without_active: u64,
    pub without_active_share: f64,
    pub releases: OutlineReleases,
    pub weeks_start: i64,
    pub weeks: Vec<u32>,
    pub waiting: Option<Vec<u32>>,
    pub left_behind: Option<LeftBehind>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LanguageShare {
    pub name: String,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OutlineReleases {
    pub events: u32,
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub typical_gap_days_all: Option<i64>,
    pub since_last_days: Option<i64>,
    pub last: Option<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LeftBehind {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub gone_share: f64,
    pub owner: RowMain,
    pub owner_last: Option<i64>,
    pub since: u32,
    pub next: Option<Knower>,
}

/// How many counted commits after a moment changed a file whose path is or was in a folder.
fn changed_since(a: &Analysis<'_>, dir: &[u8], time: i64) -> u32 {
    let (paths, track) = (&a.index().paths, a.track());
    let from = track.time.partition_point(|&t| t <= time);
    let after = from.min(a.span().end)..a.span().end;
    let mut changed = vec![false; after.len()];
    let inside = (0..paths.len() as u32)
        .map(FileId)
        .filter(|&f| paths.path(f).is_some_and(|p| p.starts_with(dir)));
    for f in inside {
        for &p in a.by_file().within(f.idx(), &after) {
            if let Some(slot) = changed.get_mut(p as usize - after.start) {
                *slot = track.is_counted(p as usize);
            }
        }
    }
    changed.iter().filter(|&&c| c).count() as u32
}

impl LeftBehind {
    /// The area that weighs most among those whose commits were mostly made by people now Gone: who of them made the most, how many counted commits changed it after their last one, and who Active knows it next.
    fn of(
        a: &Analysis<'_>,
        cx: &Context<'_>,
        directories: &[DirectoryOwnership],
        lasts: &Lasts,
    ) -> Option<LeftBehind> {
        let (index, code) = (a.index(), Code::of(a));
        let (d, gone_share) = risk::most_departed(a, directories, lasts, &code.source)?;
        let owner = d
            .owners
            .iter()
            .find(|o| lasts.presence(o.author) == Presence::Gone)?;
        let last = lasts.last(owner.author);
        let since = last.map_or(0, |t| changed_since(a, &d.dir, t));
        Some(LeftBehind {
            folder: risk::folder_name(&d.dir),
            lines: code.source.get(d.node as usize).copied().unwrap_or(0),
            commits: d.commits,
            gone_share,
            owner: RowMain {
                person: cx.person(index, owner.author),
                commits: owner.commits,
                share: ratio(u64::from(owner.commits), u64::from(d.commits)),
                state: Presence::Gone,
            },
            owner_last: last,
            since,
            next: next_of(
                d.owners.iter().map(|o| (o.author, o.commits)),
                index,
                cx,
                lasts,
                owner.author,
            ),
        })
    }
}

impl Outline {
    /// A repository in short, at the anchor: its size, the year up to it beside the year before, who keeps it and who made it, its releases, three years of commits week by week with those that waited for a release at each week's end, and an area whose owner left.
    pub fn of(input: &Input<'_>, held: &impl Held) -> Outline {
        let anchor = input.anchor;
        let whole = Analysis::on(
            input.index,
            input.mainline,
            Window::all(anchor),
            input.options,
        );
        let year = whole.over(Window::last(365, anchor));
        let earlier = whole.over(Window::last(365, anchor - 365 * DAY));
        let index = input.index;
        let cx = input.context("all");
        let shared = held.shared(&whole);
        let lasts = &shared.lasts;
        let totals = whole.totals();
        let health = whole.health(&[], None);
        let firsts = firsts(&whole);
        let everyone = makers(&whole);
        let code = Code::of(&whole);
        let known = summary::knowledge(&code.files, &MainOwners::of(&whole), lasts);
        let without = known.lines - known.active;
        let rhythm = rhythm_of(input.releases, anchor);
        let weeks_start = Step::Week.start(whole.clock(anchor)) - (WEEKS - 1) * 7 * DAY;
        let (track, span) = (whole.track(), whole.span());
        let week = |n: i64| whole.day_start((weeks_start + n * 7 * DAY).div_euclid(DAY));
        let before = |time: i64| {
            let at = track.time.partition_point(|&t| t < time);
            at.min(span.end) as u32
        };
        let weeks = (0..WEEKS)
            .map(|n| match n + 1 {
                WEEKS => span.end as u32 - before(week(n)),
                next => before(week(next)) - before(week(n)),
            })
            .collect();
        let people = track.who.get(span.clone()).unwrap_or_default();
        let last = people
            .iter()
            .enumerate()
            .rev()
            .find_map(|(p, &who)| Some((*track.time.get(p)?, Track::person(who)?)));
        let shipping = Shipping::held(input, held);
        let dirs = Dirs::of(&whole);
        let languages = whole.languages().languages;
        Outline {
            anchor,
            first_commit: totals.first_commit,
            last_commit: last.map(|l| l.0),
            last_by: last.map(|l| cx.person(index, l.1)),
            commits: whole.commit_count(),
            people: totals.people as u32,
            files: totals.files,
            folders: (1..dirs.len() as u32).filter(|&d| dirs.is_held(d)).count() as u32,
            code_lines: totals.code_lines,
            language: languages.first().map(|l| LanguageShare {
                name: l.name.to_string(),
                share: ratio(l.lines, totals.code_lines),
            }),
            maintainers: health
                .maintainers
                .iter()
                .take(MAINTAINERS)
                .map(|m| cx.person(index, m.author))
                .collect(),
            maintainers_total: health.maintainers.len() as u32,
            year: Numbers::of(&year, &firsts, input.lines_counted),
            year_before: Numbers::of(&earlier, &firsts, input.lines_counted),
            bus_factor: health.bus_factor,
            bus_factor_before: earlier.health(&[], None).bus_factor,
            year_people: makers(&year)
                .into_iter()
                .take(YEAR_PEOPLE)
                .map(|o| PersonCommits {
                    person: cx.person(index, o.author),
                    commits: o.commits,
                })
                .collect(),
            most: everyone.first().map(|o| RowMain {
                person: cx.person(index, o.author),
                commits: o.commits,
                share: ratio(u64::from(o.commits), u64::from(whole.activity().0)),
                state: lasts.presence(o.author),
            }),
            without_active: without,
            without_active_share: ratio(without, known.lines),
            releases: OutlineReleases {
                events: rhythm.events,
                in_year: rhythm.in_year,
                typical_gap_days: rhythm.typical_gap_days,
                typical_gap_days_all: rhythm.typical_gap_days_all,
                since_last_days: rhythm.since_last_days,
                last: rhythm_tags(input.releases)
                    .into_iter()
                    .filter(|&(_, t)| t <= anchor)
                    .max_by(|x, y| by_day_and_version((&x.0, x.1), (&y.0, y.1)))
                    .map(|(name, time)| Release { name, time }),
            },
            weeks_start,
            weeks,
            waiting: shipping.iter().next().map(|s| {
                (1..=WEEKS)
                    .map(|w| s.waiting((week(w) - 1).min(anchor)))
                    .collect()
            }),
            left_behind: LeftBehind::of(
                &whole,
                &cx,
                &shared.ownership(&whole).directories,
                lasts,
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, CAT};
    use crate::sections::Fresh;

    #[test]
    fn a_repository_in_short() {
        let index = Script::new()
            .commits(12, 900, ANN, &["src/core/a.rs"])
            .commits(6, 500, BOB, &["src/web/b.rs", "docs/b.md"])
            .commits(2, 300, BOB, &["src/core/a.rs"])
            .commits(4, 20, CAT, &["src/web/b.rs"])
            .lines("src/core/a.rs", 60)
            .lines("src/web/b.rs", 40)
            .index();
        let o = Outline::of(&scripted::input(&index, &[]), &Fresh);
        assert_eq!((o.commits, o.people, o.code_lines), (24, 3, 100));
        assert_eq!((o.files, o.folders), (3, 4));
        assert_eq!(o.last_commit, Some(ANCHOR - 17 * DAY));
        assert_eq!(o.last_by.as_ref().map(|p| p.name.as_str()), Some("Cat"));
        assert_eq!(
            (o.year.commits, o.year.people, o.year.first_time),
            (6, 2, 1)
        );
        assert_eq!((o.year_before.commits, o.year_before.people), (6, 1));
        assert_eq!((o.bus_factor, o.bus_factor_before), (Some(2), Some(1)));
        assert_eq!(o.maintainers.len(), 1);
        let most = o.most.unwrap();
        assert_eq!(
            (most.commits, most.share, most.state),
            (12, 0.5, Presence::Gone)
        );
        assert_eq!((o.without_active, o.without_active_share), (100, 1.0));
        assert_eq!(o.weeks.len(), 156);
        assert_eq!(o.weeks.iter().sum::<u32>(), 24);
        assert_eq!(o.waiting, None);
        let left = o.left_behind.unwrap();
        assert_eq!(left.folder, "src/core/");
        assert_eq!((left.lines, left.commits, left.since), (60, 14, 2));
        assert_eq!(left.owner.person.name, "Ann");
        assert_eq!(left.owner.share, 0.857);
        assert_eq!(left.owner_last, Some(ANCHOR - 889 * DAY));
        assert_eq!(left.next, None);
    }

    #[test]
    fn a_repository_with_no_commit_has_nothing_to_say() {
        let index = Script::new().index();
        let o = Outline::of(&scripted::input(&index, &[]), &Fresh);
        assert_eq!((o.commits, o.last_commit, o.bus_factor), (0, None, None));
        assert_eq!((o.most, o.language, o.left_behind), (None, None, None));
        assert_eq!(o.releases.last, None);
    }
}
