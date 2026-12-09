#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use commitscape_forge::owners::{parse_owned, parse_states, state_query, RepoState};
use commitscape_forge::{ForgeError, Remote};

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/owners/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("fixture")
}

fn state(name: &str, private: bool, archived: bool, pushed_at: Option<i64>) -> RepoState {
    RepoState {
        remote: Remote::parse(&format!("https://github.com/{name}")).expect("a remote"),
        private,
        archived,
        pushed_at,
    }
}

#[test]
fn an_owners_page_lists_its_repositories_and_the_next_cursor() {
    let (listed, next) = parse_owned(&fixture("page.json"))
        .expect("read")
        .expect("an account");
    assert_eq!(
        listed,
        [
            state("acme/rockets", false, false, Some(1_764_504_000)),
            state("acme/vault", true, true, None),
        ]
    );
    assert_eq!(next.as_deref(), Some("Y3Vyc29yOjI="));
    let (last, next) = parse_owned(&fixture("last.json"))
        .expect("read")
        .expect("an account");
    assert_eq!(last.len(), 1);
    assert_eq!(next, None);
}

#[test]
fn an_unknown_owner_is_none() {
    assert_eq!(parse_owned(&fixture("nobody.json")).expect("read"), None);
}

#[test]
fn states_are_in_the_order_asked_with_none_for_a_missing_repository() {
    let found = parse_states(&fixture("states.json"), 2).expect("read");
    assert_eq!(
        found,
        [
            Some(state("acme/rockets", false, true, Some(1_764_504_000))),
            None
        ]
    );
    let query = state_query(2);
    assert!(
        query.contains("r1: repository(owner: $o1, name: $n1)"),
        "{query}"
    );
    assert!(matches!(
        parse_states(
            br#"{"errors":[{"type":"RATE_LIMITED","message":"spent"}]}"#,
            1
        ),
        Err(ForgeError::RateLimited { .. })
    ));
}
