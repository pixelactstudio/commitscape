#![allow(clippy::indexing_slicing)]

use commitscape_metrics::{Analysis, Options, Window};

use super::scripted::{self, Script, ANCHOR, ANN, BOB, CAT, DAY};
use crate::api;
use crate::over_time::{self, Periods, Spells, Step};

const BOT: (&str, &str) = ("dependabot[bot]", "bot@example.com");

fn index() -> commitscape_core::Index {
    let wide: Vec<String> = (0..60).map(|n| format!("wide/{n}.rs")).collect();
    let wide: Vec<&str> = wide.iter().map(String::as_str).collect();
    Script::new()
        .commits(12, 700, ANN, &["src/a.rs"])
        .commits(3, 100, ANN, &["src/a.rs"])
        .commits(4, 400, BOB, &["src/b.rs"])
        .commits(2, 10, CAT, &["src/c.rs"])
        .commit(9, CAT, &wide)
        .commits(2, 20, BOT, &["Cargo.lock"])
        .index()
}

fn names(flow: &over_time::PeopleFlow, ids: impl Iterator<Item = u32>) -> Vec<String> {
    let mut out: Vec<String> = ids
        .filter_map(|id| flow.named.iter().find(|p| p.id == id))
        .map(|p| p.name.clone())
        .collect();
    out.sort();
    out
}

#[test]
fn each_month_says_who_joined_came_back_and_went_quiet() {
    let index = index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let flow = over_time::flow(&a, &input.context("all"), &Spells::of(&a));
    assert_eq!(flow.step, "month");
    let all = |f: fn(&over_time::FlowMonth) -> &Vec<u32>| {
        names(&flow, flow.months.iter().flat_map(|m| f(m).iter().copied()))
    };
    assert_eq!(all(|m| &m.joined), ["Ann", "Bob", "Cat"]);
    assert_eq!(all(|m| &m.returned), ["Ann"]);
    assert_eq!(all(|m| &m.went_quiet), ["Ann", "Bob"]);
    let last = flow.months.last().unwrap();
    assert_eq!(last.end, ANCHOR);
    assert_eq!(last.active, 2);
    for w in flow.months.windows(2) {
        assert_eq!(w[1].start, w[0].end + 1);
    }
}

#[test]
fn tenure_bus_factor_and_first_timers_follow_the_people_of_the_window() {
    let index = index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let people = api::People::of(&a, &input.context("all"), &api::Shared::of(&a));
    assert_eq!(people.tenure.people, 3);
    let bucket = |days: u32| {
        people
            .tenure
            .buckets
            .iter()
            .find(|b| b.from_days <= days && b.to_days.is_none_or(|t| days < t))
            .map(|b| (b.people, b.active))
    };
    assert_eq!(bucket(600), Some((1, 1)));
    assert_eq!(bucket(2), Some((2, 1)));
    let set: Vec<&str> = people
        .bus_factor
        .people
        .iter()
        .map(|p| p.person.name.as_str())
        .collect();
    assert_eq!(set, ["Ann", "Bob"]);
    assert_eq!(people.bus_factor.commits, 22);
    assert_eq!(people.bus_factor.held, 19);
    assert!(people.first_timers.is_empty());
    assert_eq!(people.bulk_commits, 1);
    let cat = people
        .people
        .iter()
        .find(|p| p.person.name == "Cat")
        .unwrap();
    assert_eq!((cat.commits, cat.bulk), (3, 1));

    let year = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
    let people = api::People::of(&year, &input.context("1y"), &api::Shared::of(&year));
    let first: Vec<&str> = people
        .first_timers
        .iter()
        .map(|f| f.person.name.as_str())
        .collect();
    assert_eq!(first, ["Cat"]);
    assert_eq!(people.first_timers[0].commits, 3);
}

#[test]
fn activity_over_time_counts_kinds_bots_and_sizes_per_week() {
    let index = index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
    let activity = api::Activity::of(&a, &input.context("1y"), &api::Shared::of(&a));
    let t = &activity.over_time;
    assert_eq!(t.step, "week");
    assert_eq!(t.kinds.len(), t.periods[0].kinds.len());
    for p in &t.periods {
        assert_eq!((p.start / DAY + 3).rem_euclid(7), 0);
        assert_eq!(p.kinds.iter().sum::<u32>(), p.commits);
    }
    let commits: u32 = t.periods.iter().map(|p| p.commits).sum();
    assert_eq!(commits, 8);
    assert_eq!(t.periods.iter().map(|p| p.bots).sum::<u32>(), 2);
    assert_eq!(t.periods.iter().map(|p| p.bulk).sum::<u32>(), 1);
    assert_eq!(t.periods.iter().map(|p| p.max_files).max(), Some(60));
    let s = &activity.sizes;
    assert_eq!((s.commits, s.bulk, s.max, s.median), (8, 1, 60, 1));
    assert_eq!(s.buckets.iter().map(|b| b.commits).sum::<u32>(), 8);
    assert_eq!(s.buckets.last().map(|b| b.to), Some(None));
}

#[test]
fn overview_counts_quarters_over_the_whole_history_and_periods_over_the_window() {
    let index = index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
    let o = api::Overview::of(&a, &input.context("30d"), &api::Shared::of(&a));
    assert_eq!(o.lines_over_time.step, "week");
    assert!(!o.lines_over_time.counted);
    assert!(o.lines_over_time.periods.len() >= 5);
    let commits: u32 = o.quarters.iter().map(|q| q.commits).sum();
    assert_eq!(commits, 24);
    let joined: u32 = o.quarters.iter().map(|q| q.joined).sum();
    assert_eq!(joined, 3);
    assert_eq!(o.quarters.last().map(|q| q.end), Some(ANCHOR));
    let all = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    assert_eq!(Periods::of(&all).step, Step::Month);
    assert_eq!(
        Step::Month.start(ANCHOR + 5 * DAY),
        Step::Month.start(ANCHOR)
    );
}

#[test]
fn co_authors_of_squash_merges_count_in_commits_and_active_days_but_not_the_bus_factor() {
    let squash = "feat: land the branch (#7)\n\n* one\n* two\n\nCo-authored-by: Bob <bob@example.com>\nCo-authored-by: Dee <dee@example.com>\nCo-authored-by: Cat Stone <cat@other.example>\nCo-authored-by: dependabot[bot] <bot@example.com>\nCo-authored-by: Ann <ann@example.com>\n";
    let index = Script::new()
        .commits_saying(2, 10, ANN, &["src/a.rs"], squash)
        .commit(5, BOB, &["src/b.rs"])
        .commit(3, ("Cat Stone", "cat@example.com"), &["src/c.rs"])
        .index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let shared = api::Shared::of(&a);
    let people = api::People::of(&a, &input.context("all"), &shared);
    let row = |name: &str| {
        people
            .people
            .iter()
            .find(|p| p.person.name == name)
            .map(|p| (p.commits, p.co_authored, p.active_days))
    };
    assert_eq!(row("Ann"), Some((2, 0, 2)));
    assert_eq!(row("Bob"), Some((3, 2, 3)));
    assert_eq!(row("Dee"), Some((2, 2, 2)));
    assert_eq!(row("Cat Stone"), Some((3, 2, 3)));
    assert_eq!(people.people.len(), 4);
    assert_eq!(people.basis.people, 3);
    assert_eq!(a.activity(), (4, 3, 4));
    assert!(people.bots.is_empty());
    assert_eq!(people.bus_factor.commits, 4);
    assert_eq!(people.bus_factor.held, 4);
    assert_eq!(people.bus_factor.people.len(), 3);
    let dee = people
        .people
        .iter()
        .find(|p| p.person.name == "Dee")
        .map(|p| commitscape_core::AuthorId(p.person.id))
        .unwrap();
    let person = api::Person::of(&a, &input.context("all"), &shared, dee).unwrap();
    assert_eq!(person.co_authored, 2);
    assert!(person.work.is_empty());
}

#[test]
fn a_person_works_with_the_other_owners_of_their_busiest_files() {
    use super::scripted::DAN;
    let index = Script::new()
        .commits(3, 50, ANN, &["src/a.rs"])
        .commits(2, 40, ANN, &["src/b.rs"])
        .commits(2, 30, BOB, &["src/a.rs"])
        .commit(20, CAT, &["src/a.rs"])
        .commits(4, 10, CAT, &["src/b.rs"])
        .commits(5, 5, DAN, &["src/c.rs"])
        .index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let shared = api::Shared::of(&a);
    let cx = input.context("all");
    let ann = api::People::of(&a, &cx, &shared)
        .people
        .iter()
        .find(|p| p.person.name == "Ann")
        .map(|p| commitscape_core::AuthorId(p.person.id))
        .unwrap();
    let person = api::Person::of(&a, &cx, &shared, ann).unwrap();
    let with: Vec<(&str, u32, u32)> = person
        .works_with
        .iter()
        .map(|w| (w.person.name.as_str(), w.files, w.commits))
        .collect();
    assert_eq!(with, [("Cat", 2, 5), ("Bob", 1, 2)]);
    assert!(person.works_with.iter().all(|w| w.state.is_some()));
}

#[test]
fn several_people_leaving_leave_the_areas_and_files_only_they_hold_actively() {
    use super::risk;
    use super::scripted::DAN;
    let index = Script::new()
        .commits(6, 30, ANN, &["src/a.rs"])
        .commits(5, 20, BOB, &["src/b.rs"])
        .commit(15, BOB, &["src/a.rs"])
        .commits(2, 10, CAT, &["lib/c.rs"])
        .commits(2, 400, DAN, &["old/d.rs"])
        .lines("src/a.rs", 10)
        .lines("src/b.rs", 20)
        .lines("lib/c.rs", 5)
        .lines("old/d.rs", 7)
        .index();
    let input = scripted::input(&index, &[]);
    let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
    let shared = api::Shared::of(&a);
    let cx = input.context("all");
    let id = |name: &str| {
        (0..index.authors.len() as u32)
            .map(commitscape_core::AuthorId)
            .find(|&p| index.authors.get(p).is_some_and(|x| x.name == name))
            .unwrap()
    };
    let base = risk::person::Base::of(&a, ANCHOR);
    let left = risk::RiskPeople::of(&a, &cx, &shared, &base, &[id("Ann"), id("Bob")]).unwrap();
    let files: Vec<(&str, u32)> = left
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.lines))
        .collect();
    assert_eq!(files, [("src/b.rs", 20), ("src/a.rs", 10)]);
    assert_eq!(left.knowledge.code_lines, 42);
    assert_eq!(left.knowledge.without_active_now, 7);
    assert_eq!(left.knowledge.without_active_after, 37);
    assert_eq!(left.folders.len(), 1);
    assert!(left.folders[0].folder.starts_with("src"));
    let mut holders = left.folders[0].holders.clone();
    holders.sort_unstable();
    let mut want = vec![id("Ann").0, id("Bob").0];
    want.sort_unstable();
    assert_eq!(holders, want);
    let one = risk::RiskPeople::of(&a, &cx, &shared, &base, &[id("Ann")]).unwrap();
    assert!(one.folders.is_empty());
    assert_eq!(
        risk::person::ids_of("3, 3,x,7"),
        [commitscape_core::AuthorId(3), commitscape_core::AuthorId(7)]
    );
    assert!(risk::RiskPeople::of(&a, &cx, &shared, &base, &[]).is_none());
}
