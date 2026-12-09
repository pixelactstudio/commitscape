#![allow(clippy::expect_used)]

use commitscape_core::{AuthorId, AuthorTable, PersonTraits, Signature, SignatureId};
use commitscape_index::identity::{Account, IdentityRules};
use commitscape_index::{resolve_authors, Mailmap};

fn sig(name: &str, email: &str) -> Signature {
    Signature {
        name: name.to_string(),
        email: email.to_string(),
    }
}

fn resolve(sigs: &[Signature], rules: &IdentityRules) -> AuthorTable {
    let used = (1..=sigs.len() as u32).collect();
    resolve_authors(sigs.to_vec(), used, rules)
}

fn plain() -> IdentityRules {
    IdentityRules::default()
}

fn people(t: &AuthorTable) -> Vec<Vec<u32>> {
    t.iter()
        .map(|(_, a)| a.signatures.iter().map(|s| s.0).collect())
        .collect()
}

fn traits_of(t: &AuthorTable, signature: u32) -> PersonTraits {
    let person = t.person_of(SignatureId(signature)).expect("resolved");
    t.get(person).expect("a person").traits
}

#[test]
fn the_same_full_name_joins_two_addresses() {
    let t = resolve(
        &[
            sig("Dev Talan", "dev.talan@gmail.example"),
            sig("Dev Talan", "84081651+devtalan@users.noreply.github.com"),
            sig("Pat Other", "pat@example.com"),
        ],
        &plain(),
    );
    assert_eq!(people(&t), vec![vec![0, 1], vec![2]]);
    assert!(traits_of(&t, 0).contains(PersonTraits::SAME_NAME));
    assert!(traits_of(&t, 0).merged());
    assert!(!traits_of(&t, 2).merged());
}

#[test]
fn names_match_ignoring_case_accents_and_spacing() {
    let t = resolve(
        &[
            sig("José  García", "jose@home.example"),
            sig("jose garcia", "jgarcia@work.example"),
            sig("JOSÉ GARCÍA ", "jose.garcia@uni.example"),
        ],
        &plain(),
    );
    assert_eq!(people(&t), vec![vec![0, 1, 2]]);
}

#[test]
fn a_single_word_name_is_only_suggested() {
    let t = resolve(
        &[
            sig("Ryan", "ryan@home.example"),
            sig("Ryan", "ryan.b@work.example"),
        ],
        &plain(),
    );
    assert_eq!(people(&t), vec![vec![0], vec![1]]);
    assert_eq!(
        t.suspected_duplicates,
        vec![vec![AuthorId(0), AuthorId(1)]],
        "suggested, so the user can decide"
    );
}

#[test]
fn generic_names_never_join() {
    let t = resolve(
        &[
            sig("Your Name", "one@example.com"),
            sig("Your Name", "two@example.com"),
            sig("root user", "root@a.example"),
            sig("Root User", "root@b.example"),
        ],
        &plain(),
    );
    assert_eq!(t.len(), 4, "placeholder names are not evidence");
}

#[test]
fn a_renamed_github_account_is_one_account() {
    let t = resolve(
        &[
            sig("Ryan", "46247385+ryandev2@users.noreply.github.com"),
            sig("Ryan", "46247385+RyanLandDev@users.noreply.github.com"),
            sig("Sam", "11111+ryandev2@users.noreply.github.com"),
        ],
        &plain(),
    );
    assert_eq!(people(&t), vec![vec![0, 1], vec![2]]);
    assert!(
        !traits_of(&t, 0).merged(),
        "the noreply rule is exact, so there is nothing to undo"
    );
}

fn ryan() -> Vec<Signature> {
    vec![
        sig("Ryan", "ryantuijp@hotmail.example"),
        sig("Ryan", "46247385+ryandev2@users.noreply.github.com"),
        sig("ryandev2", "ryantuijp@hotmail.example"),
        sig("RyanLand", "ryanlandofficial@hotmail.example"),
        sig("Ryan Tuijp", "ryan.tuijp2@uni.example"),
        sig("Ryan Tuijp", "RyanTuijp@hotmail.example"),
        sig("Ryan", "46247385+RyanLandDev@users.noreply.github.com"),
        sig("RyanLandDev", "ryanlandofficial@hotmail.example"),
    ]
}

#[test]
fn without_github_a_name_or_address_that_is_a_noreply_login_joins_that_account() {
    let t = resolve(&ryan(), &plain());
    assert_eq!(people(&t), vec![vec![0, 1, 2, 3, 4, 5, 6, 7]]);
    assert!(traits_of(&t, 0).contains(PersonTraits::SAME_LOGIN));
    assert!(t.suspected_duplicates.is_empty());
}

#[test]
fn github_accounts_join_what_names_cannot() {
    let mut rules = plain();
    for email in [
        "ryantuijp@hotmail.example",
        "ryanlandofficial@hotmail.example",
    ] {
        rules.accounts.insert(
            email.to_string(),
            Account {
                id: 46247385,
                login: "RyanLandDev".to_string(),
            },
        );
    }
    let t = resolve(&ryan(), &rules);
    assert_eq!(people(&t), vec![vec![0, 1, 2, 3, 4, 5, 6, 7]]);
    let traits = traits_of(&t, 0);
    assert!(traits.contains(PersonTraits::SAME_ACCOUNT));
    assert!(traits.contains(PersonTraits::SAME_NAME));
    assert!(t.suspected_duplicates.is_empty());
}

#[test]
fn an_undone_merge_stays_apart_and_says_so() {
    let sigs = [
        sig("Dev Talan", "dev.talan@gmail.example"),
        sig("Dev Talan", "84081651+devtalan@users.noreply.github.com"),
    ];
    assert_eq!(people(&resolve(&sigs, &plain())), vec![vec![0, 1]]);
    let mut rules = plain();
    rules.kept_apart.push(vec![
        "dev.talan@gmail.example".to_string(),
        "github:84081651".to_string(),
    ]);

    let t = resolve(&sigs, &rules);
    assert_eq!(people(&t), vec![vec![0], vec![1]]);
    assert!(traits_of(&t, 0).contains(PersonTraits::KEPT_APART));
    assert!(traits_of(&t, 1).contains(PersonTraits::KEPT_APART));
    assert!(
        t.suspected_duplicates.is_empty(),
        "what the user split is not suggested again"
    );

    rules.kept_apart.clear();
    assert_eq!(people(&resolve(&sigs, &rules)), vec![vec![0, 1]], "redo");
}

#[test]
fn the_mailmap_still_comes_first_and_cannot_be_undone() {
    let mut rules = IdentityRules {
        mailmap: Mailmap::parse(b"Alice Example <alice@example.com> <alice@work.example>\n"),
        ..IdentityRules::default()
    };
    let sigs = [
        sig("Alice Example", "alice@example.com"),
        sig("A. Example", "alice@work.example"),
    ];
    let merged = resolve(&sigs, &rules);
    let person = merged.person_of(SignatureId(0)).expect("resolved");
    assert!(!merged.get(person).expect("a person").traits.merged());
    rules.kept_apart.push(vec!["alice@example.com".to_string()]);
    assert_eq!(people(&resolve(&sigs, &rules)), vec![vec![0, 1]]);
}

#[test]
fn bots_are_grouped_as_bots_and_never_joined_by_name() {
    let t = resolve(
        &[
            sig(
                "dependabot[bot]",
                "49699333+dependabot[bot]@users.noreply.github.com",
            ),
            sig(
                "github-actions[bot]",
                "41898282+github-actions[bot]@users.noreply.github.com",
            ),
            sig("github-actions", "action@github.com"),
            sig("Renovate Bot", "bot@renovateapp.com"),
            sig("Alice Example", "alice@example.com"),
        ],
        &plain(),
    );
    for s in 0..4 {
        assert!(traits_of(&t, s).is_bot(), "signature {s}");
    }
    assert!(!traits_of(&t, 4).is_bot());
    assert_eq!(t.len(), 5);
}

#[test]
fn a_name_that_is_someone_elses_login_joins_them() {
    let t = resolve(
        &[
            sig("Ryan", "46247385+RyanLandDev@users.noreply.github.com"),
            sig("RyanLandDev", "ryanlandofficial@hotmail.example"),
            sig("Ryan", "ryan@elsewhere.example"),
        ],
        &plain(),
    );
    assert_eq!(people(&t), vec![vec![0, 1], vec![2]]);
    assert!(traits_of(&t, 0).contains(PersonTraits::SAME_LOGIN));
    assert_eq!(t.suspected_duplicates, vec![vec![AuthorId(0), AuthorId(1)]]);
}
