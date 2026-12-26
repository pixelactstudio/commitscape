#![allow(clippy::expect_used, clippy::indexing_slicing)]

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Duration;

use commitscape_forge::depfacts::{
    fetch_known, fetch_with, parse, query, slug, variables, DepCommit, RepoFacts, AGAIN, BATCH,
    SAMPLE,
};
use commitscape_forge::registry::instant;
use commitscape_forge::{ForgeError, Remote};

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!("{}/tests/{name}", env!("CARGO_MANIFEST_DIR"))).expect("fixture")
}

fn remote(url: &str) -> Remote {
    Remote::parse(url).expect("remote")
}

#[test]
fn one_query_asks_for_each_repository_under_an_alias() {
    let q = query(3);
    for i in 0..3 {
        assert!(q.contains(&format!("r{i}: repository(owner: $o{i}, name: $n{i})")));
    }
    assert!(!q.contains("r3:"));
    assert!(q.contains("history(since: $since, first: 100)"));
    assert!(q.contains("latestRelease { publishedAt tagName }"));
    assert_eq!(BATCH, 10);

    let repos = [
        remote("https://github.com/dtolnay/itoa"),
        remote("https://github.com/TanStack/query"),
    ];
    let vars = variables(&repos, 1_733_616_000);
    assert_eq!(vars["since"], "2024-12-08T00:00:00Z");
    assert_eq!(vars["o1"], "TanStack");
    assert_eq!(vars["n1"], "query");
    assert_eq!(slug(&repos[1]), "tanstack/query");
}

#[test]
fn a_recorded_answer_gives_each_repositorys_facts_in_the_order_asked() {
    let (facts, silent) = parse(&fixture("depfacts.json"), 5).expect("answer");
    assert_eq!(silent.into_iter().collect::<Vec<_>>(), [4]);
    assert_eq!(facts.len(), 5);

    let itoa = facts[0].as_ref().expect("itoa");
    assert_eq!(itoa.repo, "dtolnay/itoa");
    assert!(!itoa.archived);
    assert_eq!(itoa.pushed_at, instant("2026-11-09T01:42:33Z"));
    assert_eq!(itoa.latest_release, instant("2026-11-09T01:43:03Z"));
    assert_eq!(itoa.total_commits, 54);
    assert_eq!(itoa.commits.len(), 54);
    assert!(!itoa.sampled);
    assert_eq!(
        itoa.commits[0].at,
        instant("2026-11-09T01:42:12Z").expect("time")
    );
    assert_eq!(itoa.commits[0].person().as_deref(), Some("user1"));

    let left_pad = facts[1].as_ref().expect("left-pad");
    assert!(left_pad.archived);
    assert_eq!(left_pad.latest_release, None);
    assert!(left_pad.commits.is_empty());
    assert!(!left_pad.sampled);

    let query = facts[2].as_ref().expect("query");
    assert_eq!(query.repo, "TanStack/query");
    assert_eq!(query.total_commits, 1921);
    assert_eq!(query.commits.len() as u64, SAMPLE);
    assert!(query.sampled);

    assert_eq!(facts[3], None);
    assert_eq!(facts[4], None);
}

#[test]
fn sampled_means_github_has_more_than_a_hundred_commits_in_the_year() {
    let answer = |total: u64| {
        format!(
            r#"{{"data":{{"r0":{{"nameWithOwner":"a/b","isArchived":false,"pushedAt":null,"latestRelease":null,
            "defaultBranchRef":{{"target":{{"history":{{"totalCount":{total},"nodes":[]}}}}}}}}}}}}"#
        )
    };
    let sampled = |total| {
        parse(answer(total).as_bytes(), 1).expect("answer").0[0]
            .as_ref()
            .expect("facts")
            .sampled
    };
    assert!(!sampled(100));
    assert!(sampled(101));
}

#[test]
fn an_empty_repository_has_no_history() {
    let body = br#"{"data":{"r0":{"nameWithOwner":"a/b","isArchived":false,"pushedAt":"2024-01-01T00:00:00Z","latestRelease":null,"defaultBranchRef":null}}}"#;
    let (facts, _) = parse(body, 1).expect("answer");
    let facts = facts[0].as_ref().expect("facts");
    assert_eq!(facts.total_commits, 0);
    assert!(facts.commits.is_empty());
    assert!(!facts.sampled);
}

#[test]
fn people_are_their_login_else_their_email() {
    let commit = |login: Option<&str>, email: Option<&str>| DepCommit {
        at: 0,
        login: login.map(str::to_string),
        email: email.map(str::to_string),
    };
    assert_eq!(
        commit(Some("ada"), Some("ada@example.com"))
            .person()
            .as_deref(),
        Some("ada")
    );
    assert_eq!(
        commit(None, Some("Ada@Example.com")).person().as_deref(),
        Some("ada@example.com")
    );
    assert_eq!(commit(None, None).person(), None);
}

#[test]
fn a_spent_rate_limit_or_an_unreadable_answer_is_an_error() {
    assert!(matches!(
        parse(&fixture("rate-limited.json"), 1),
        Err(ForgeError::RateLimited { .. })
    ));
    assert!(matches!(
        parse(br#"{"errors":[{"message":"Something went wrong"}]}"#, 1),
        Err(ForgeError::Unreadable(m)) if m == "Something went wrong"
    ));
    assert!(matches!(
        parse(b"<html>", 1),
        Err(ForgeError::Unreadable(_))
    ));
}

#[test]
fn a_repository_github_did_not_answer_for_is_not_taken_for_one_it_does_not_have() {
    let body = br#"{"data":{
        "r0":{"nameWithOwner":"a/kept","isArchived":false,"pushedAt":null,"latestRelease":null,"defaultBranchRef":null},
        "r1":null,
        "r2":null,
        "r3":{"nameWithOwner":"a/half","isArchived":false,"pushedAt":null,"latestRelease":null,"defaultBranchRef":{"target":{"history":null}}}
    },"errors":[
        {"type":"NOT_FOUND","path":["r1"],"message":"Could not resolve to a Repository"},
        {"path":["r2"],"message":"Something went wrong while executing your query"},
        {"path":["r3","defaultBranchRef","target","history"],"message":"The query timed out"}
    ]}"#;
    let (facts, silent) = parse(body, 4).expect("answer");
    let known: Vec<bool> = facts.iter().map(Option::is_some).collect();
    assert_eq!(known, [true, false, false, false]);
    assert_eq!(silent.into_iter().collect::<Vec<_>>(), [2, 3]);
}

#[test]
fn a_query_github_is_too_busy_for_is_asked_again_in_halves_and_only_the_rest_is_unanswered() {
    let repos: Vec<Remote> = (0..30)
        .map(|i| remote(&format!("https://github.com/acme/r{i:02}")))
        .collect();
    let answer = |remotes: &[Remote]| {
        let data: serde_json::Map<String, serde_json::Value> = remotes
            .iter()
            .enumerate()
            .map(|(i, r)| {
                let facts = serde_json::json!({ "nameWithOwner": slug(r), "isArchived": false });
                (format!("r{i}"), facts)
            })
            .collect();
        serde_json::json!({ "data": data }).to_string().into_bytes()
    };
    for (at_once, parts) in [(1, 3), (4, 4)] {
        let asked = Mutex::new(Vec::new());
        let (found, unanswered) = fetch_with(&repos, BATCH, Duration::ZERO, at_once, |remotes| {
            asked.lock().expect("a count").push(remotes.len());
            if remotes.iter().any(|r| r.name == "r07") {
                return Err(ForgeError::Busy(502));
            }
            Ok(answer(remotes))
        })
        .expect("the rest is answered");
        let asked = asked.into_inner().expect("a count");
        if at_once == 1 {
            assert_eq!(asked.get(..5), Some(&[10, 10, 10, 5, 5][..]));
        }
        assert!(asked.len() <= parts + AGAIN);
        assert_eq!(unanswered.into_iter().collect::<Vec<_>>(), ["acme/r07"]);
        assert_eq!(found.len(), 29);

        let asked = Mutex::new(0);
        let down = fetch_with(&repos, BATCH, Duration::ZERO, at_once, |_| {
            *asked.lock().expect("a count") += 1;
            Err(ForgeError::Busy(503))
        });
        assert!(matches!(down, Err(ForgeError::Busy(503))));
        assert_eq!(asked.into_inner().expect("a count"), parts + AGAIN);
    }
}

#[test]
fn a_repository_whose_head_did_not_move_is_answered_from_what_was_kept() {
    let names = ["same", "moved", "aged", "new", "busy"];
    let repos: Vec<Remote> = names
        .iter()
        .map(|n| remote(&format!("https://github.com/acme/{n}")))
        .collect();
    let whole = |name: &str, head: &str, days: &[u32]| {
        let nodes: Vec<serde_json::Value> = days
            .iter()
            .map(|d| {
                serde_json::json!({
                    "committedDate": format!("2026-01-{d:02}T00:00:00Z"),
                    "author": { "email": "ada@example.com", "user": { "login": "ada" } }
                })
            })
            .collect();
        serde_json::json!({
            "nameWithOwner": format!("acme/{name}"), "isArchived": false,
            "defaultBranchRef": { "target": {
                "oid": head, "history": { "totalCount": days.len(), "nodes": nodes }
            } }
        })
    };
    let head = |name: &str, head: &str, total: u64| {
        serde_json::json!({
            "nameWithOwner": format!("acme/{name}"), "isArchived": true,
            "defaultBranchRef": { "target": { "oid": head, "history": { "totalCount": total } } }
        })
    };
    let asked = Mutex::new(Vec::new());
    let ask = |is_whole: bool, remotes: &[Remote]| {
        for r in remotes {
            asked
                .lock()
                .expect("a list")
                .push((is_whole, r.name.clone()));
        }
        let data: serde_json::Map<String, serde_json::Value> = remotes
            .iter()
            .enumerate()
            .map(|(i, r)| {
                let facts = match (is_whole, r.name.as_str()) {
                    (true, name) => whole(name, "b", &[20]),
                    (false, "same") => head("same", "a", 2),
                    (false, "aged") => head("aged", "a", 1),
                    (false, "busy") => head("busy", "a", 3),
                    (false, name) => head(name, "b", 3),
                };
                (format!("r{i}"), facts)
            })
            .collect();
        Ok(serde_json::json!({ "data": data }).to_string().into_bytes())
    };
    let known: BTreeMap<String, RepoFacts> = ["same", "moved", "aged", "busy"]
        .iter()
        .map(|name| {
            let days: &[u32] = if *name == "aged" { &[8, 2] } else { &[9, 8] };
            let body = serde_json::json!({ "data": { "r0": whole(name, "a", days) } }).to_string();
            let (facts, _) = parse(body.as_bytes(), 1).expect("an answer");
            (format!("acme/{name}"), facts[0].clone().expect("facts"))
        })
        .collect();
    let since = 1_767_571_200;
    let (found, unread) = fetch_known(&repos, &known, since, ask).expect("an answer");
    assert!(unread.is_empty());
    let mut asked = asked.into_inner().expect("a list");
    asked.sort();
    let of = |whole: bool, names: &[&str]| -> Vec<(bool, String)> {
        names.iter().map(|n| (whole, n.to_string())).collect()
    };
    assert_eq!(
        asked,
        [
            of(false, &["aged", "busy", "moved", "same"]),
            of(true, &["busy", "moved", "new"])
        ]
        .concat()
    );
    let commits = |name: &str| found[&format!("acme/{name}")].commits.len();
    assert_eq!(names.map(commits), [2, 1, 1, 1, 1]);
    assert!(found["acme/same"].archived, "the rest is as it is now");
}

#[test]
fn one_failed_or_refused_query_keeps_what_the_others_answered() {
    let repos: Vec<Remote> = (0..60)
        .map(|n| remote(&format!("https://github.com/acme/r{n:02}")))
        .collect();
    let empty = |remotes: &[Remote]| {
        let data: serde_json::Map<String, serde_json::Value> = (0..remotes.len())
            .map(|i| {
                let facts = serde_json::json!({ "nameWithOwner": "acme/x", "isArchived": false });
                (format!("r{i}"), facts)
            })
            .collect();
        serde_json::json!({ "data": data }).to_string().into_bytes()
    };
    let second = |why: fn() -> ForgeError| {
        let asked = Mutex::new(0);
        let answer = fetch_with(&repos, BATCH, Duration::ZERO, 1, |remotes| {
            let mut asked = asked.lock().expect("a count");
            *asked += 1;
            if *asked == 2 {
                return Err(why());
            }
            Ok(empty(remotes))
        });
        let (found, unanswered) = answer.expect("the rest is answered");
        (
            asked.into_inner().expect("a count"),
            found.len(),
            unanswered.len(),
        )
    };
    assert_eq!(
        second(|| ForgeError::Failed("connection reset".into())),
        (8, 60, 0)
    );
    assert_eq!(
        second(|| ForgeError::RateLimited { reset_at: None }),
        (2, 10, 50)
    );
}
