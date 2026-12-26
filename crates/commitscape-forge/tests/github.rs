#![allow(clippy::expect_used)]

use commitscape_forge::client::{read_answer, token_from};
use commitscape_forge::{ForgeError, GitHub, Host, Pull, Remote};

const JULY_1_2025: i64 = 1_751_328_000;
const HOUR: i64 = 3_600;

#[test]
fn a_remote_url_names_the_repository_on_its_host() {
    let github = |owner: &str, name: &str| {
        Some(Remote {
            host: Host::GitHub,
            owner: owner.to_string(),
            name: name.to_string(),
        })
    };
    for url in [
        "git@github.com:acme/rocket.git",
        "git@github.com:acme/rocket",
        "https://github.com/acme/rocket.git",
        "https://github.com/acme/rocket/",
        "https://user@github.com/acme/rocket",
        "ssh://git@github.com/acme/rocket.git",
        "ssh://git@github.com:22/acme/rocket.git",
        "git://github.com/acme/rocket.git",
    ] {
        assert_eq!(Remote::parse(url), github("acme", "rocket"), "{url}");
    }
    for url in [
        "https://gitlab.com/acme/rocket.git",
        "/home/me/code/rocket",
        "https://github.com/acme",
        "",
    ] {
        assert_eq!(Remote::parse(url), None, "{url}");
    }
}

fn acme() -> GitHub {
    GitHub::from_graphql(include_bytes!("acme-rocket.json")).expect("the response parses")
}

#[test]
fn the_response_says_whether_the_repository_is_archived() {
    assert!(!acme().archived);
    let archived = GitHub::from_graphql(
        br#"{"data":{"repository":{"isArchived":true,"recentIssues":{"nodes":[]}}}}"#,
    )
    .expect("the response parses");
    assert!(archived.archived);
    assert!(archived.recent_issues.is_empty());
}

#[test]
fn an_issues_first_answer_is_the_first_comment_by_someone_else() {
    let g = acme();
    let may_1 = JULY_1_2025 - 61 * 24 * HOUR;
    let june_28 = JULY_1_2025 - 3 * 24 * HOUR;
    let asked: Vec<(i64, Option<i64>)> = g
        .recent_issues
        .iter()
        .map(|i| (i.created, i.first_answer))
        .collect();
    assert_eq!(
        asked,
        vec![
            (may_1, Some(may_1 + 5 * HOUR)),
            (JULY_1_2025 - 16 * 24 * HOUR, None),
            (june_28, Some(june_28 + 2 * HOUR)),
        ]
    );
}

#[test]
fn a_response_github_really_sent_parses() {
    let g = GitHub::from_graphql(include_bytes!("t3code.json")).expect("the response parses");
    assert!(!g.archived);
    assert_eq!(g.recent_issues.len(), 100);
}

const JUNE_1_2025: i64 = JULY_1_2025 - 30 * 24 * HOUR;
const DAY: i64 = 24 * HOUR;

#[test]
fn one_answer_holds_stars_issues_and_pull_requests_people_opened() {
    let g =
        GitHub::from_graphql(include_bytes!("acme-responses.json")).expect("the response parses");
    assert!(!g.archived);
    assert_eq!(g.stars, 1234);
    let issues: Vec<(i64, Option<i64>)> = g
        .recent_issues
        .iter()
        .map(|i| (i.created, i.first_answer))
        .collect();
    assert_eq!(
        issues,
        vec![
            (JUNE_1_2025, Some(JUNE_1_2025 + 6 * HOUR)),
            (JUNE_1_2025 + 9 * DAY, None),
        ]
    );
    let june = |day: i64, hour: i64| JUNE_1_2025 + (day - 1) * DAY + hour * HOUR;
    assert_eq!(
        g.recent_pulls,
        vec![
            Pull {
                created: june(2, 0),
                first_review: Some(june(2, 10)),
                merged: Some(june(4, 0)),
            },
            Pull {
                created: june(5, 0),
                first_review: None,
                merged: None,
            },
            Pull {
                created: june(6, 0),
                first_review: Some(june(6, 2)),
                merged: Some(june(6, 12)),
            },
        ]
    );
}

#[test]
fn an_answer_without_pull_requests_has_none() {
    let g = GitHub::from_graphql(
        br#"{"data":{"repository":{"isArchived":false,"recentIssues":{"nodes":[]}}}}"#,
    )
    .expect("the response parses");
    assert!(g.recent_pulls.is_empty());
    assert_eq!(g.stars, 0);
    let t3 = GitHub::from_graphql(include_bytes!("t3code.json")).expect("the response parses");
    assert_eq!(t3.recent_pulls.len(), 100);
    assert!(t3.recent_pulls.iter().any(|p| p.merged.is_some()));
}

#[test]
fn graphql_errors_say_what_went_wrong() {
    assert!(matches!(
        GitHub::from_graphql(include_bytes!("not-found.json")),
        Err(ForgeError::NotFound(_))
    ));
    assert!(matches!(
        GitHub::from_graphql(include_bytes!("rate-limited.json")),
        Err(ForgeError::RateLimited { reset_at: None })
    ));
}

#[test]
fn a_spent_rate_limit_is_told_apart_from_other_refusals() {
    assert_eq!(
        read_answer(200, Some("10"), None, b"{}").ok(),
        Some(b"{}".to_vec())
    );
    assert!(matches!(
        read_answer(403, Some("0"), Some("1751328000"), b"{}"),
        Err(ForgeError::RateLimited {
            reset_at: Some(1_751_328_000)
        })
    ));
    assert!(matches!(
        read_answer(429, None, None, b"You have exceeded a secondary rate limit"),
        Err(ForgeError::RateLimited { reset_at: None })
    ));
    assert!(matches!(
        read_answer(401, None, None, b"Bad credentials"),
        Err(ForgeError::BadToken)
    ));
    assert!(matches!(
        read_answer(
            403,
            Some("4000"),
            None,
            b"Resource not accessible by integration"
        ),
        Err(ForgeError::Failed(_))
    ));
    assert!(matches!(
        read_answer(502, None, None, b""),
        Err(ForgeError::Busy(502))
    ));
}

#[test]
fn the_token_is_github_token_then_gh_token_then_gh() {
    let env = |pairs: &'static [(&'static str, &'static str)]| {
        move |name: &str| {
            pairs
                .iter()
                .find(|(k, _)| *k == name)
                .map(|(_, v)| (*v).to_string())
        }
    };
    let gh = || Some("from-gh\n".to_string());
    let none = || None;
    assert_eq!(
        token_from(env(&[("GITHUB_TOKEN", "a"), ("GH_TOKEN", "b")]), gh).as_deref(),
        Some("a")
    );
    assert_eq!(
        token_from(env(&[("GITHUB_TOKEN", " "), ("GH_TOKEN", "b")]), gh).as_deref(),
        Some("b")
    );
    assert_eq!(token_from(env(&[]), gh).as_deref(), Some("from-gh"));
    assert_eq!(token_from(env(&[]), none), None);
}

#[test]
#[ignore = "asks GitHub over the network through gh; run with --ignored"]
fn fetches_a_public_repository_through_gh() {
    let remote = Remote::parse("https://github.com/rust-lang/rust").expect("a GitHub remote");
    let g = GitHub::fetch(&remote).expect("gh answers");
    assert!(!g.archived);
    assert!(!g.recent_issues.is_empty());
}

#[test]
fn commit_authors_are_read_in_the_order_they_were_asked() {
    let shas = vec!["a".repeat(40), "b".repeat(40), "c".repeat(40)];
    let query = commitscape_forge::client::authors_query(&shas);
    assert!(query.contains(&format!("c1: object(oid: \"{}\")", "b".repeat(40))));
    let body = br#"{"data":{"repository":{"c0":{"author":{"user":{"login":"ann"}}},"c1":{"author":{"user":null}},"c2":null}}}"#;
    assert_eq!(
        commitscape_forge::client::authors_from(body, 3),
        vec![Some("ann".to_string()), None, None]
    );
    assert_eq!(
        commitscape_forge::client::authors_from(b"not json", 2),
        vec![None, None]
    );
}
