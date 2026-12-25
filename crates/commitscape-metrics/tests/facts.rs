#![allow(clippy::expect_used, clippy::indexing_slicing)]

mod made_up;
mod plain;
mod support;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use commitscape_core::{
    kind_by, role_of, scope_of, AuthorId, CommitFlags, CommitMeta, FileId, Role,
};
use commitscape_metrics::facts::{quarter_of, Facts, Made, Subjects, NONE};
use commitscape_metrics::{compare_text, Owner, Work};

use plain::{around, each, owners, pairs_of, ratio, DAY};

#[test]
fn commits_files_and_the_clock_are_counted_as_a_plain_pass_counts_them() {
    each(6, |a, plain, at| {
        assert_eq!(a.offset(), plain.offset, "{at}");
        let counts = a.commits();
        assert_eq!(counts.in_window, plain.window().count() as u64, "{at}");
        assert_eq!(counts.counted, plain.counted().count() as u64, "{at}");
        assert_eq!(a.commit_count() as usize, plain.made().count(), "{at}");
        assert_eq!(
            counts.merges + counts.bulk + counts.counted,
            counts.in_window,
            "{at}"
        );
        let (all, people) = (plain.churn(false), plain.churn(true));
        for f in (0..a.index().paths.len()).map(|f| FileId(f as u32)) {
            assert_eq!(a.churn_of(f), all.get(&f).copied().unwrap_or(0), "{at}");
            let theirs = people.get(&f).copied().unwrap_or(0);
            assert_eq!(a.churned_by_people()[f.idx()], theirs, "{at}");
            assert_eq!(a.commits_by_people_on(f), theirs, "{at}");
        }
        let churn: Vec<(FileId, u32)> = a.churn().iter().map(|c| (c.file, c.commits)).collect();
        assert_eq!(churn, plain.most_first(&all), "{at}");
        let hottest = a.hottest().map(|c| (c.file, c.commits));
        assert_eq!(hottest, churn.first().copied(), "{at}");
        let sizes = a.changeset_sizes();
        let mut plain_sizes: Vec<u32> = plain.made().map(|c| c.changes_len).collect();
        plain_sizes.sort_unstable();
        assert_eq!(sizes.max, plain_sizes.last().copied().unwrap_or(0), "{at}");
        assert_eq!(sizes.commits as usize, plain_sizes.len(), "{at}");
    });
}

#[test]
fn people_are_counted_as_a_plain_pass_counts_them() {
    each(6, |a, plain, at| {
        let mut by: BTreeMap<AuthorId, (u32, u32, BTreeSet<i64>, Vec<i64>)> = BTreeMap::new();
        let mut helpers: BTreeSet<AuthorId> = BTreeSet::new();
        for c in plain.made() {
            let helped = a.index().co_authors_of(c);
            helpers.extend(&helped);
            let who = a.index().author_of(c).expect("an author");
            for (p, co) in std::iter::once((who, 0)).chain(helped.into_iter().map(|p| (p, 1))) {
                let e = by.entry(p).or_default();
                e.0 += 1;
                e.1 += co;
                e.2.insert(plain.day(c.time));
                e.3.push(c.time);
            }
        }
        for bots in [false, true] {
            let mut expected: Vec<_> = by
                .iter()
                .filter(|(p, _)| a.index().authors.is_bot(**p) == bots)
                .map(|(p, e)| {
                    let (first, last) = (e.3.iter().min(), e.3.iter().max());
                    (
                        *p,
                        e.0,
                        e.1,
                        e.2.len() as u32,
                        first.copied(),
                        last.copied(),
                    )
                })
                .collect();
            expected.sort_by_key(|e| (std::cmp::Reverse(e.1), e.0));
            let listed = if bots { a.bots() } else { a.contributors() };
            let found: Vec<_> = listed
                .iter()
                .map(|c| {
                    let days = c.active_days;
                    let ends = (Some(c.first), Some(c.last));
                    (c.author, c.commits, c.co_authored, days, ends.0, ends.1)
                })
                .collect();
            assert_eq!(found, expected, "{at}");
        }
        let made: Vec<AuthorId> = plain.made().filter_map(|c| plain.person(c)).collect();
        let people: BTreeSet<AuthorId> = made.iter().copied().collect();
        let everyone = people.union(&helpers).count();
        assert_eq!(
            a.activity(),
            (made.len() as u32, people.len() as u32, everyone as u32),
            "{at}"
        );
        let mut last: BTreeMap<AuthorId, i64> = BTreeMap::new();
        for c in plain.made() {
            last.extend(a.index().author_of(c).map(|p| (p, c.time)));
        }
        for (id, m) in (0u32..).zip(&a.made().by) {
            let theirs = last.get(&AuthorId(id)).copied();
            assert_eq!((m.authored > 0).then_some(m.last_authored), theirs, "{at}");
        }
        let in_days = Made::of(a.index(), a.track(), a.span(), 1);
        assert_eq!(&in_days, a.made(), "{at}");
    });
}

#[test]
fn owners_of_folders_and_files_are_those_a_plain_pass_finds() {
    each(6, |a, plain, at| {
        let folders = plain.folders();
        let ownership = a.ownership();
        let found: BTreeMap<Vec<u8>, Vec<(AuthorId, u32)>> = ownership
            .directories
            .iter()
            .map(|d| (d.dir.clone(), pairs_of(&d.owners)))
            .collect();
        let expected: BTreeMap<Vec<u8>, Vec<(AuthorId, u32)>> = folders
            .iter()
            .filter(|(_, by)| by.values().sum::<u32>() >= plain.options.ownership_min_commits)
            .map(|(dir, by)| (dir.clone(), owners(by)))
            .collect();
        assert_eq!(found, expected, "{at}");
        assert_eq!(ownership.directory_count as usize, expected.len(), "{at}");
        for d in &ownership.directories {
            assert_eq!(d.commits, d.owners.iter().map(|o| o.commits).sum::<u32>());
            let mut held = 0;
            let enough = d.owners.iter().position(|o| {
                held += o.commits;
                f64::from(held) > 0.8 * f64::from(d.commits)
            });
            assert_eq!(Some(d.bus_factor as usize), enough.map(|n| n + 1), "{at}");
        }
        assert!(ownership.directories.windows(2).all(|w| {
            let key = |d: &commitscape_metrics::DirectoryOwnership| {
                (d.bus_factor, std::cmp::Reverse(d.commits))
            };
            key(&w[0]) <= key(&w[1])
        }));
        let alone = |d: &&commitscape_metrics::DirectoryOwnership| d.bus_factor == 1;
        let held: Vec<&[u8]> = ownership
            .directories
            .iter()
            .filter(alone)
            .filter(|d| {
                !ownership.directories.iter().filter(alone).any(|outer| {
                    outer.dir.len() < d.dir.len()
                        && d.dir.starts_with(&outer.dir)
                        && outer.owners[0].author == d.owners[0].author
                })
            })
            .map(|d| d.dir.as_slice())
            .collect();
        let found: Vec<&[u8]> = ownership
            .held_alone()
            .iter()
            .map(|d| d.dir.as_slice())
            .collect();
        assert_eq!(found, held, "{at}");
        let mut listed: Vec<(u32, Owner, u32)> = ownership
            .held_alone()
            .iter()
            .map(|d| (d.node, d.owners[0], d.commits))
            .collect();
        listed.sort_unstable_by_key(|(node, _, _)| *node);
        let mut light: Vec<(u32, Owner, u32)> = a
            .held_alone_in(a.span())
            .iter()
            .map(|h| {
                let (author, commits) = (h.person, h.theirs);
                (h.node, Owner { author, commits }, h.commits)
            })
            .collect();
        light.sort_unstable_by_key(|(node, _, _)| *node);
        assert_eq!(light, listed, "{at}");

        let few = if plain.all.len() > 1_000 { 1 } else { 12 };
        for f in plain.ranked().into_iter().take(few) {
            let who = |bulk: bool, all: Vec<&CommitMeta>| {
                let mut by: BTreeMap<AuthorId, u32> = BTreeMap::new();
                for c in all {
                    if !c.is_merge() && plain.bulk(c) == bulk && plain.files(c).contains(&f) {
                        if let Some(p) = plain.person(c) {
                            *by.entry(p).or_default() += 1;
                        }
                    }
                }
                owners(&by)
            };
            let mut expected = who(false, plain.window().collect());
            if expected.is_empty() && who(false, plain.history().collect()).is_empty() {
                expected = who(true, plain.window().collect());
            }
            assert_eq!(pairs_of(&a.owners_of(f)), expected, "{at}");
            let touching: Vec<_> = plain
                .counted()
                .filter(|c| plain.files(c).contains(&f))
                .map(|c| c.id)
                .collect();
            let found: Vec<_> = a
                .commits_touching(&[f])
                .iter()
                .rev()
                .map(|c| c.id)
                .collect();
            assert_eq!(found, touching, "{at}");
        }
    });
}

#[test]
fn each_authors_work_and_lines_are_those_a_plain_pass_finds() {
    each(3, |a, plain, at| {
        let mut lines: BTreeMap<AuthorId, (u64, u64, u32, u32)> = BTreeMap::new();
        for c in plain.counted() {
            let Some(p) = plain.person(c) else {
                continue;
            };
            if c.flags.contains(CommitFlags::BLAME_IGNORED) {
                continue;
            }
            let e = lines.entry(p).or_default();
            for ch in a.index().changes_of(c) {
                if plain.skipped(ch.file) {
                    continue;
                }
                match ch.lines() {
                    Some(d) => {
                        e.0 += u64::from(d.added);
                        e.1 += u64::from(d.removed);
                        e.2 += 1;
                    }
                    None => e.3 += 1,
                }
            }
        }
        let found: BTreeMap<AuthorId, (u64, u64, u32, u32)> = a
            .lines_by_person()
            .into_iter()
            .map(|(p, l)| (p, (l.added, l.removed, l.counted, l.uncounted)))
            .collect();
        assert_eq!(found, lines, "{at}");
        let made = a.lines_made();
        for (id, _) in a.index().authors.iter() {
            let theirs = lines.get(&id).map_or((0, 0), |l| (l.0, l.1));
            assert_eq!(made[id.idx()], theirs, "{at}");
            let mut work: HashMap<FileId, u32> = HashMap::new();
            for c in plain
                .counted()
                .filter(|c| a.index().author_of(c) == Some(id))
            {
                for ch in a.index().changes_of(c) {
                    if role_of(plain.path(ch.file)) != Role::Dependencies {
                        *work.entry(ch.file).or_default() += 1;
                    }
                }
            }
            let found: Vec<(FileId, u32)> =
                a.work_of(id).iter().map(|w| (w.file, w.commits)).collect();
            assert_eq!(found, plain.most_first(&work), "{at}");
        }
    });
}

#[test]
fn change_coupling_finds_the_pairs_a_plain_pass_finds() {
    each(2, |a, plain, at| {
        for people in [false, true] {
            let churn = plain.churn(people);
            let pairs = plain.pairs(people);
            let found = if people {
                a.coupling_by_people_where(|both, _| both >= 2, 25)
            } else {
                a.coupling()
            };
            let least = if people { 2 } else { 1 };
            let mut expected: Vec<_> = pairs
                .iter()
                .filter(|(_, &both)| both >= least)
                .map(|(&(x, y), &both)| {
                    let (n, m) = (churn[&x], churn[&y]);
                    (ratio(both, n + m - both), both, x, y, n, m)
                })
                .collect();
            expected.sort_by(|p, q| {
                q.0.total_cmp(&p.0)
                    .then(q.1.cmp(&p.1))
                    .then_with(|| compare_text(plain.path(p.2), plain.path(q.2)))
                    .then_with(|| compare_text(plain.path(p.3), plain.path(q.3)))
            });
            assert_eq!(found.kept, expected.len() as u64, "{at}");
            assert_eq!(found.pair_count, pairs.len() as u64, "{at}");
            expected.truncate(if people { 25 } else { 1_000 });
            let found: Vec<_> = found
                .pairs
                .iter()
                .map(|p| {
                    let commits = (p.first_commits, p.second_commits);
                    (p.jaccard, p.both, p.first, p.second, commits.0, commits.1)
                })
                .collect();
            assert_eq!(found, expected, "{at}");
        }
        let (ranked, churn) = (plain.ranked(), plain.churn(true));
        for f in (0..a.index().paths.len())
            .step_by(17)
            .map(|f| FileId(f as u32))
        {
            let mut together: HashMap<FileId, u32> = HashMap::new();
            for c in plain.counted().filter(|c| plain.person(c).is_some()) {
                let files = plain.files(c);
                if files.contains(&f) {
                    for g in files.into_iter().filter(|g| *g != f && ranked.contains(g)) {
                        *together.entry(g).or_default() += 1;
                    }
                }
            }
            let mut expected: Vec<(FileId, u32, u32)> = together
                .into_iter()
                .filter(|&(_, n)| n >= plain.options.coupling_support)
                .map(|(g, n)| (g, n, churn[&g]))
                .collect();
            expected.sort_by(|p, q| {
                q.1.cmp(&p.1)
                    .then(p.2.cmp(&q.2))
                    .then_with(|| compare_text(plain.path(p.0), plain.path(q.0)))
            });
            let found = a.changes_with(f);
            assert_eq!(found.commits, churn.get(&f).copied().unwrap_or(0), "{at}");
            let found: Vec<_> = found
                .partners
                .iter()
                .map(|p| (p.file, p.together, p.commits))
                .collect();
            assert_eq!(found, expected, "{at}");
        }
    });
}

#[test]
fn the_pulse_and_the_timeline_are_those_of_a_plain_pass() {
    let releases = [(
        "v1".to_string(),
        made_up::windows(9, &made_up::history(9, 9).index, 0)[0].to,
    )];
    each(6, |a, plain, at| {
        let people = a.index().authors.iter().map(|(id, _)| Some(id)).take(3);
        for who in std::iter::once(None).chain(people) {
            let made: Vec<&CommitMeta> = plain
                .made()
                .filter(|c| who.is_none_or(|w| a.index().author_of(c) == Some(w)))
                .collect();
            let pulse = a.pulse(who);
            assert_eq!(pulse.commits as usize, made.len(), "{at}");
            let days: Vec<i64> = made.iter().map(|c| plain.day(c.time)).collect();
            let from = plain.window.from.map(|f| plain.day(f));
            let to = plain.day(plain.window.to);
            let last = days.iter().copied().chain([to]).max().expect("a day");
            let first = days.iter().copied().chain(from).min().unwrap_or(last);
            assert_eq!(pulse.first_day, first, "{at}");
            assert_eq!(pulse.days.len() as i64, (last - first + 1).max(0), "{at}");
            let mut on: HashMap<i64, u32> = HashMap::new();
            let mut by: HashMap<(i64, Option<AuthorId>), u32> = HashMap::new();
            for (c, day) in made.iter().zip(&days) {
                *on.entry(*day).or_default() += 1;
                *by.entry((*day, a.index().author_of(c))).or_default() += 1;
            }
            for (d, n) in (first..).zip(&pulse.days) {
                assert_eq!(*n, on.get(&d).copied().unwrap_or(0), "{at}");
            }
            let mut week = [[0u32; 24]; 7];
            let mut work = [0u32; 13];
            for c in &made {
                let clock = c.author_clock();
                let day = (clock.div_euclid(DAY) + 3).rem_euclid(7) as usize;
                week[day][(clock.rem_euclid(DAY) / 3600) as usize] += 1;
                let roles = a.index().changes_of(c).iter();
                let roles = roles.map(|ch| role_of(plain.path(ch.file)));
                work[Work::of(roles, c.kind) as usize] += 1;
            }
            assert_eq!(pulse.week, week, "{at}");
            for k in &pulse.kinds {
                let n = made.iter().filter(|c| c.kind == k.kind).count();
                assert_eq!(k.commits as usize, n, "{at}");
            }
            assert!(
                pulse.work.iter().zip(work).all(|(w, n)| w.commits == n),
                "{at}"
            );
            if who.is_none() {
                assert_eq!(a.work(), pulse.work, "{at}");
                let split = a.commits_by_person_in(&pulse, &a.contributors(), 2);
                assert_eq!(split.days.len(), pulse.days.len(), "{at}");
                for (d, counts) in (first..).zip(&split.days) {
                    for (n, p) in counts.iter().zip(&split.people) {
                        assert_eq!(*n, by.get(&(d, Some(*p))).copied().unwrap_or(0), "{at}");
                    }
                    let all = on.get(&d).copied().unwrap_or(0);
                    assert_eq!(counts.iter().sum::<u32>(), all, "{at}");
                }
            }
        }
        let timeline = a.timeline(&releases);
        assert!(
            timeline.windows(2).all(|w| w[0].time() <= w[1].time()),
            "{at}"
        );
        let found: BTreeSet<String> = timeline.iter().map(|m| format!("{m:?}")).collect();
        assert_eq!(found.len(), timeline.len(), "{at}");
        assert_eq!(found, plain.timeline(&releases), "{at}");
    });
}

#[test]
fn totals_health_and_file_history_are_those_of_a_plain_pass() {
    each(4, |a, plain, at| {
        let t = a.totals();
        if plain.mainline.known() {
            let on: HashSet<AuthorId> =
                plain.all.iter().filter_map(|e| plain.person(e.1)).collect();
            let off: Vec<&CommitMeta> = a
                .index()
                .commits
                .iter()
                .enumerate()
                .filter(|(n, _)| !plain.mainline.holds(*n))
                .map(|(_, c)| c)
                .collect();
            let strangers: HashSet<AuthorId> = off
                .iter()
                .filter_map(|c| plain.person(c))
                .filter(|p| !on.contains(p))
                .collect();
            assert_eq!(t.commits, plain.all.len() as u64, "{at}");
            assert_eq!(t.people, on.len(), "{at}");
            assert_eq!(t.first_commit, plain.all.first().map(|e| e.1.time), "{at}");
            assert_eq!(t.last_commit, plain.all.last().map(|e| e.1.time), "{at}");
            assert_eq!(t.off_mainline_people, strangers.len(), "{at}");
            let left = off.iter().filter(|c| !c.is_merge()).count();
            assert_eq!(t.off_mainline_commits, left as u64, "{at}");
        }
        let merges = plain.all.iter().filter(|e| e.1.is_merge()).count();
        assert_eq!(t.merges, merges as u64, "{at}");

        let known = plain.mainline.known() && plain.all.len() < a.index().commits.len();
        let history = plain.file_history();
        for f in (0..a.index().paths.len()).map(|f| FileId(f as u32)) {
            if known {
                assert_eq!(a.history_of(f), history.get(&f).copied(), "{at}");
            } else {
                assert_eq!(a.history_of(f), a.index().history_of(f), "{at}");
            }
        }
        let stale = a.staleness().files;
        assert_eq!(a.stalest(), stale.first().copied(), "{at}");
        assert_eq!(a.largest_file(), a.largest().first().copied(), "{at}");

        let health = a.health(&[], None);
        let end = plain.window.to;
        let made = |from: i64, to: i64| -> Vec<&CommitMeta> {
            let all = plain.history().filter(|c| !c.is_merge());
            all.filter(|c| c.time > from && c.time <= to).collect()
        };
        let by = |all: &[&CommitMeta]| {
            let mut by: BTreeMap<AuthorId, u32> = BTreeMap::new();
            for p in all.iter().filter_map(|c| plain.person(c)) {
                *by.entry(p).or_default() += 1;
            }
            by
        };
        let lately = made(end - 90 * DAY, end);
        let earlier = made(end - 180 * DAY, end - 90 * DAY);
        assert_eq!(health.trend.commits as usize, lately.len(), "{at}");
        assert_eq!(health.trend.commits_before as usize, earlier.len(), "{at}");
        assert_eq!(health.trend.people as usize, by(&lately).len(), "{at}");
        assert_eq!(
            health.trend.people_before as usize,
            by(&earlier).len(),
            "{at}"
        );
        let keeps: Vec<(AuthorId, u32)> = owners(&by(&lately))
            .into_iter()
            .filter(|&(_, n)| n >= 3)
            .collect();
        let found: Vec<(AuthorId, u32)> = health
            .maintainers
            .iter()
            .map(|m| (m.author, m.commits))
            .collect();
        assert_eq!(found, keeps, "{at}");
        let year = owners(&by(&made(end - 365 * DAY, end)));
        let whole: u32 = year.iter().map(|o| o.1).sum();
        let mut held = 0;
        let enough = year.iter().position(|o| {
            held += o.1;
            f64::from(held) > 0.8 * f64::from(whole)
        });
        assert_eq!(
            health.bus_factor.map(|n| n as usize),
            enough.map(|n| n + 1),
            "{at}"
        );
    });
}

#[test]
fn the_code_map_holds_what_a_plain_pass_finds_under_each_path() {
    each(2, |a, plain, at| {
        let map = a.code_map();
        let ranked = plain.ranked();
        let mut paths: BTreeSet<Vec<u8>> =
            ranked.iter().flat_map(|f| around(plain.path(*f))).collect();
        paths.insert(Vec::new());
        paths.extend(ranked.iter().map(|f| plain.path(*f).to_vec()));
        let found: BTreeSet<Vec<u8>> = map.nodes.iter().map(|n| n.path.clone().into()).collect();
        assert_eq!(found, paths, "{at}");
        assert_eq!(map.nodes.len(), paths.len(), "{at}");
        let commits: Vec<(&CommitMeta, Vec<&[u8]>)> = plain
            .made()
            .filter(|c| plain.person(c).is_some())
            .map(|c| {
                let files = plain.files(c).into_iter().filter(|f| ranked.contains(f));
                (c, files.map(|f| plain.path(f)).collect())
            })
            .collect();
        for (i, n) in map.nodes.iter().enumerate() {
            let inside = |path: &[u8]| match n.file {
                Some(_) => path == n.path.as_bytes(),
                None => path.starts_with(n.path.as_bytes()),
            };
            assert!(n.parent.is_none_or(|p| p < i), "{at}");
            let head = a.index().head.iter();
            let held: Vec<_> = head
                .filter(|h| ranked.contains(&h.file) && inside(plain.path(h.file)))
                .collect();
            let lines: u64 = held.iter().map(|h| u64::from(h.loc)).sum();
            assert_eq!((n.lines, n.files as usize), (lines, held.len()), "{at}");
            let touched = held.iter().filter_map(|h| a.history_of(h.file));
            let last = touched.map(|h| h.last_touched).max().unwrap_or(0).max(0);
            assert_eq!(n.last_touched, last, "{at}");
            let mut by = [BTreeMap::new(), BTreeMap::new()];
            for (c, files) in &commits {
                if files.iter().any(|f| inside(f)) {
                    let own = &mut by[usize::from(plain.bulk(c))];
                    *own.entry(plain.person(c).expect("a person")).or_default() += 1;
                }
            }
            assert_eq!(n.churn, by[0].values().sum::<u32>(), "{at}");
            let most = owners(&by[0]).into_iter().chain(owners(&by[1])).next();
            assert_eq!(n.owner.map(|o| (o.author, o.commits)), most, "{at}");
            let size = |c: &usize| (std::cmp::Reverse(map.nodes[*c].lines), &map.nodes[*c].name);
            for w in n.children.windows(2) {
                let ((x, p), (y, q)) = (size(&w[0]), size(&w[1]));
                let order = x
                    .cmp(&y)
                    .then_with(|| compare_text(p.as_bytes(), q.as_bytes()));
                assert!(order.is_le(), "{at}");
            }
            assert!(
                n.children.iter().all(|c| map.nodes[*c].parent == Some(i)),
                "{at}"
            );
        }
    });
}

#[test]
fn what_each_commit_says_is_what_a_plain_reading_says() {
    each(0, |a, plain, at| {
        let (index, track, shape) = (a.index(), a.track(), a.shape());
        let subjects = a.subjects();
        let mut sums = vec![(0u64, 0u64)];
        for p in 0..track.len() {
            let c = track.commit(index, p).expect("a commit");
            assert_eq!(track.changes(index, p), index.changes_of(c), "{at}");
            let subject = index.subject_of(c);
            assert_eq!(
                Subjects::STEPS[usize::from(subjects.by[p])],
                kind_by(c, subject)
            );
            let scope = subjects.scope_named(subjects.scope[p]);
            assert_eq!(scope.map(str::to_string), scope_of(subject), "{at}");
            let lines = plain.lines(c);
            assert_eq!(shape.lines_at(p), lines, "{at}");
            let (added, removed) = lines.unwrap_or_default();
            let last = sums[p];
            sums.push((last.0 + added, last.1 + removed));
            let landed = c.landed_clock().div_euclid(DAY) - c.author_clock().div_euclid(DAY);
            let slot = match landed {
                ..=0 => 0,
                1 => 1,
                2..=3 => 2,
                4..=7 => 3,
                _ => 4,
            };
            assert_eq!(track.landed[p], slot, "{at}");
            assert_eq!(
                track.zones[usize::from(track.zone[p])],
                c.offset_minutes,
                "{at}"
            );
        }
        for from in (0..track.len()).step_by(37) {
            for to in (from..=track.len()).step_by(53) {
                let (a, b) = (sums[from], sums[to]);
                assert_eq!(shape.lines_in(&(from..to)), (b.0 - a.0, b.1 - a.1), "{at}");
            }
        }
        assert_eq!(quarter_of(0), 1970 * 4);
    });
}

#[test]
fn files_and_folders_are_found_by_path_and_ranked_in_the_order_of_their_text() {
    each(0, |a, plain, at| {
        let (index, tree, order) = (a.index(), a.tree(), a.order());
        for node in 0..tree.len() as u32 {
            let path = std::str::from_utf8(tree.path(index, node)).expect("text");
            assert_eq!(tree.find(index, path), Some(node), "{at}");
        }
        assert_eq!(tree.find(index, "nowhere/"), None);
        assert_eq!(tree.find(index, "nowhere"), None);
        let mut files: Vec<FileId> = plain.ranked().into_iter().collect();
        files.sort_by(|x, y| compare_text(plain.path(*x), plain.path(*y)));
        let found: Vec<FileId> = order.files.iter().map(|&f| FileId(f)).collect();
        assert_eq!(found, files, "{at}");
        for (n, f) in files.iter().enumerate() {
            assert_eq!(order.rank[f.idx()] as usize, n, "{at}");
        }
        let ranked = order.rank.iter().filter(|&&r| r != NONE).count();
        assert_eq!(ranked, files.len(), "{at}");
    });
}

#[test]
fn what_is_kept_beside_an_index_fits_in_the_room_told_for_it() {
    each(0, |a, _, at| {
        let (index, facts) = (a.index(), a.facts());
        facts.shape(index);
        facts.subjects(index);
        facts.touched(index);
        facts.by_file(index);
        facts.by_node(index);
        facts.by_author(index);
        let held = facts.heap_bytes();
        assert!(held > 0, "{at}");
        assert!(held <= Facts::room(index), "{at}: {held}");
    });
}
