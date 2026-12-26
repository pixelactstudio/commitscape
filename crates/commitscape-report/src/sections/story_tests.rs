#![allow(clippy::indexing_slicing)]

use commitscape_core::{AuthorId, Index, LineDelta, Oid};
use commitscape_index::source::RawChangeKind::{Added, Modified};
use commitscape_index::{index_from_scratch, ScriptedRepo};
use commitscape_metrics::{Analysis, Options, Window, ON_MAINLINE};

use super::scripted::{self, Script, Who, ANCHOR, ANN, BOB, CAT, DAY};
use crate::api;

const BOT: Who = ("dependabot[bot]", "bot@example.com");

struct Step {
    time: i64,
    written: i64,
    offset: i16,
    who: Who,
    paths: &'static [&'static str],
    said: &'static str,
}

fn step(
    days_ago: i64,
    hour: i64,
    offset: i16,
    who: Who,
    paths: &'static [&'static str],
    said: &'static str,
) -> Step {
    let written = ANCHOR - days_ago * DAY + hour * 3600 - i64::from(offset) * 60;
    Step {
        time: written,
        written,
        offset,
        who,
        paths,
        said,
    }
}

fn repo(steps: Vec<Step>) -> Index {
    let mut steps = steps;
    steps.sort_by_key(|s| s.time);
    let mut repo = ScriptedRepo::new();
    let mut seen = std::collections::HashSet::new();
    for (n, s) in steps.iter().enumerate() {
        let spec: Vec<(&[u8], _, Oid)> = s
            .paths
            .iter()
            .map(|p| {
                let kind = if seen.insert(*p) { Added } else { Modified };
                let mut id = [2u8; 20];
                for (slot, b) in id.iter_mut().zip((n as u32).to_be_bytes()) {
                    *slot = b;
                }
                (p.as_bytes(), kind, Oid(id))
            })
            .collect();
        repo = repo
            .commit(s.time, s.who, &spec)
            .authored(s.written, s.offset)
            .said(s.said);
    }
    for p in seen {
        repo = repo.head_file(p.as_bytes(), "x\n");
    }
    match index_from_scratch(&repo) {
        Ok(i) => i,
        Err(never) => match never {},
    }
}

#[test]
fn the_overview_counts_the_window_before_every_month_and_who_is_active() {
    let index = Script::new()
        .commits(3, 400, ANN, &["src/a.rs"])
        .commits(4, 300, BOB, &["src/b.rs"])
        .commits(2, 200, CAT, &["src/c.rs"])
        .commits(2, 20, ANN, &["src/a.rs"])
        .commit(10, BOB, &["src/b.rs"])
        .index();
    let input = scripted::input(&index, &[]);
    let year = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
    let o = api::Overview::of(&year, &input.context("1y"), &api::Shared::of(&year));
    assert_eq!(o.commits, 9);
    let before = o.before.as_ref().unwrap();
    assert_eq!(before.commits, 3);
    let named: Vec<(&str, u32)> = before
        .people
        .iter()
        .map(|p| (p.person.name.as_str(), p.commits))
        .collect();
    assert_eq!(named, [("Ann", 3)]);
    assert_eq!(o.months.iter().map(|m| m.commits).sum::<u32>(), 12);
    assert_eq!(o.months.iter().map(|m| m.people).max(), Some(2));
    assert!(o.months.iter().all(|m| m.lines.is_none()));
    for w in o.months.windows(2) {
        assert!(w[1].start > w[0].start);
    }
    assert_eq!(o.active_people, 2);
    assert_eq!(o.people_months.len(), o.people.len());
    assert_eq!(o.month_starts.len(), 13);
    for (row, p) in o.people_months.iter().zip(&o.people) {
        assert_eq!(row.len(), o.month_starts.len());
        assert_eq!(row.iter().sum::<u32>(), p.commits);
    }

    let all = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let o = api::Overview::of(&all, &input.context("all"), &api::Shared::of(&all));
    assert!(o.before.is_none());
    assert!(o.month_starts.len() <= 24);
    let people = api::People::of(&all, &input.context("all"), &api::Shared::of(&all));
    assert_eq!(people.months.len(), people.people.len());
    assert_eq!(people.month_starts, o.month_starts);
}

#[test]
fn the_activity_reads_weeks_clocks_landing_and_what_it_leaves_out() {
    let index = repo(vec![
        step(374, 12, 60, ANN, &["src/a.rs"], "fix: an old one"),
        step(10, 12, 60, ANN, &["src/a.rs"], "feat: one"),
        Step {
            written: ANCHOR - 12 * DAY + 12 * 3600,
            ..step(9, 12, 60, ANN, &["src/a.rs"], "feat: two")
        },
        Step {
            written: ANCHOR - 18 * DAY,
            ..step(8, 12, -480, BOB, &["src/b.rs"], "feat: three")
        },
        step(7, 12, 0, BOT, &["Cargo.lock"], "chore: bump"),
    ]);
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
    let activity = api::Activity::of(&a, &input.context("1y"), &api::Shared::of(&a));
    let offsets: Vec<(i32, u32, u32)> = activity
        .offsets
        .iter()
        .map(|o| (o.minutes, o.commits, o.people))
        .collect();
    assert_eq!(offsets, [(60, 2, 1), (-480, 1, 1)]);
    assert_eq!(activity.landed, [1, 0, 1, 0, 1]);
    let apart = &activity.apart;
    assert_eq!(
        (apart.bots, apart.merges, apart.bulk, apart.off_mainline),
        (1, 0, 0, 0)
    );
    let kinds: Vec<&str> = activity
        .kinds_before
        .iter()
        .map(|k| k.kind.as_str())
        .collect();
    assert_eq!(kinds, ["fixes"]);
    assert!(activity.line_sizes.is_none());
    let weeks = &activity.weeks;
    assert_eq!(weeks.iter().map(|w| w.commits).sum::<u32>(), 4);
    assert_eq!(weeks.iter().map(|w| w.people).sum::<u32>(), 2);
    assert_eq!(weeks.iter().map(|w| w.year_before).sum::<u32>(), 1);
    assert!(weeks
        .iter()
        .all(|w| (w.start / DAY + 3).rem_euclid(7) == 0 && w.added.is_none()));
    let first = weeks.iter().find(|w| w.year_before == 1).unwrap();
    assert!(first.commits >= 1);

    let mut index = index;
    index.aside = Default::default();
    for change in &mut index.changes {
        change.set_lines(Some(LineDelta {
            added: 1,
            removed: 0,
        }));
    }
    let a = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
    let counted = super::Input {
        lines_counted: true,
        ..scripted::input(&index, &[])
    };
    let activity = api::Activity::of(&a, &counted.context("1y"), &api::Shared::of(&a));
    let sizes = activity.line_sizes.unwrap();
    assert_eq!(sizes.buckets.len(), 5);
    assert_eq!(
        sizes.buckets.iter().map(|b| b.commits).sum::<u32>(),
        sizes.commits
    );
    assert_eq!(sizes.commits, 3);
    assert!(activity.weeks.iter().all(|w| w.added.is_some()));
}

#[test]
fn a_persons_activity_counts_only_their_commits_on_the_mainline() {
    let index = repo(vec![
        step(400, 12, 0, ANN, &["src/a.rs"], "fix: an old one"),
        step(10, 12, 0, ANN, &["src/a.rs"], "feat: one"),
        step(9, 12, 0, ANN, &["src/a.rs"], "feat: two"),
        step(8, 12, 0, BOB, &["src/b.rs"], "feat: three"),
    ]);
    let input = scripted::input(&index, &[]);
    let cx = input.context("1y");
    let year = Window::last(365, ANCHOR);
    let ann = index.author_of(&index.commits[0]).unwrap();
    let bob = index.author_of(&index.commits[3]).unwrap();
    let count = |a: &api::Activity| a.days.iter().flatten().sum::<u32>();

    let theirs = api::Activity::of_person(&index, &[], year, Options::default(), &cx, ann);
    assert_eq!(count(&theirs), 2);
    assert_eq!(theirs.people.len(), 1);
    assert_eq!(theirs.weeks.iter().map(|w| w.year_before).sum::<u32>(), 1);
    assert!(theirs.week.is_empty() && theirs.offsets.is_empty());
    let bobs = api::Activity::of_person(&index, &[], year, Options::default(), &cx, bob);
    assert_eq!(count(&bobs), 1);
    let nobody = api::Activity::of_person(&index, &[], year, Options::default(), &cx, AuthorId(99));
    assert_eq!(count(&nobody), 0);

    let mut bits = vec![ON_MAINLINE; index.commits.len()];
    bits[2] = 0;
    let on_main = api::Activity::of_person(&index, &bits, year, Options::default(), &cx, ann);
    assert_eq!(count(&on_main), 1);
    assert_eq!(
        (
            on_main.apart.off_mainline,
            on_main.apart.off_mainline_people
        ),
        (1, 0)
    );
    let narrowed = api::person_bits(&index, &bits, bob);
    assert_eq!(narrowed.len(), index.commits.len() + 1);
    assert_eq!(narrowed.iter().filter(|b| *b & ON_MAINLINE != 0).count(), 2);
}

#[test]
fn a_person_carries_kinds_roles_and_habits_against_everyone() {
    let index = repo(vec![
        step(5, 7, 330, ANN, &["src/a.rs", "tests/a_test.rs"], "fix: x"),
        step(4, 23, 330, ANN, &["src/a.rs"], "feat: y"),
        step(3, 10, 330, ANN, &["docs/readme.md"], "docs: z"),
        step(5, 12, 0, BOB, &["src/b.rs"], "feat: b"),
    ]);
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
    let ann = scripted::id_of(&index, ANN);
    let p = api::Person::of(&a, &input.context("30d"), &api::Shared::of(&a), ann).unwrap();
    let mut kinds: Vec<&str> = p.kinds.iter().map(|k| k.kind.as_str()).collect();
    kinds.sort_unstable();
    assert_eq!(kinds, ["docs", "features", "fixes"]);
    let roles: Vec<(&str, u32, u32)> = p
        .roles
        .iter()
        .map(|r| (r.role.as_str(), r.files, r.commits))
        .collect();
    assert_eq!(roles, [("code", 1, 2), ("docs", 1, 1), ("test", 1, 1)]);
    let habit = |id: &str| {
        p.habits
            .iter()
            .find(|h| h.id == id)
            .map(|h| (h.count, h.of, (h.everyone * 100.0).round()))
    };
    assert_eq!(habit("tests"), Some((1, 2, 33.0)));
    assert_eq!(habit("fixes"), Some((1, 3, 25.0)));
    assert_eq!(habit("docs"), Some((1, 3, 25.0)));
    assert_eq!(p.habits.len(), 3);
}

#[test]
fn each_suspected_pair_says_why_and_how_many_commits_each_made() {
    let index = Script::new()
        .commits(3, 30, ("Ryan", "ryan@home.example"), &["a.rs"])
        .commit(20, ("Ryan", "ryan.b@work.example"), &["b.rs"])
        .commits(2, 10, ("Sam Okafor", "sam@one.example"), &["c.rs"])
        .commit(5, ("S. Okafor", "sam@two.example"), &["d.rs"])
        .index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let people = api::People::of(&a, &input.context("all"), &api::Shared::of(&a));
    let mut seen: Vec<(String, Vec<u32>)> = people
        .suspects
        .iter()
        .map(|s| (s.reason.clone(), s.commits.clone()))
        .collect();
    seen.sort();
    assert_eq!(
        seen,
        [
            ("same_email_name".to_string(), vec![2, 1]),
            ("same_name".to_string(), vec![3, 1]),
        ]
    );
    let ryan = scripted::id_of(&index, ("Ryan", ""));
    let logins: std::collections::HashMap<_, _> = index
        .authors
        .iter()
        .filter(|(_, au)| au.name == "Ryan")
        .map(|(id, _)| (id, "ryanb".to_string()))
        .collect();
    assert!(logins.contains_key(&ryan));
    let group = people
        .suspects
        .iter()
        .find(|s| s.reason == "same_name")
        .unwrap();
    let ids = group
        .people
        .iter()
        .map(|p| commitscape_core::AuthorId(p.id))
        .collect();
    let suspected = crate::story::Suspected::of(&index, ids, group.commits.clone());
    assert_eq!(suspected.reason(&logins), "same_account");
}
