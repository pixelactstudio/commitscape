#![allow(clippy::indexing_slicing)]

use std::collections::{BTreeSet, HashMap};

use super::{changes_of, read_log};

fn named(eco: &str, name: &str) -> (String, String) {
    (eco.to_string(), name.to_string())
}

#[test]
fn the_log_keeps_manifest_changes_with_their_blobs_newest_first() {
    let log = "\u{1}c3\u{1f}300\u{1f}dependabot[bot]\u{1f}49699333+dependabot[bot]@users.noreply.github.com\n\n:100644 100644 b2 b3 M\tweb/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:100644 100644 aa bb M\tREADME.md\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 b1 A\tweb/package.json\n:000000 100644 0000000000000000000000000000000000000000 n1 A\tnode_modules/x/package.json\n";
    let commits = read_log(log);
    assert_eq!(commits.len(), 2);
    assert_eq!(
        (commits[0].at, commits[0].name.as_str()),
        (300, "dependabot[bot]")
    );
    assert_eq!(
        commits[1].files,
        vec![("web/package.json".to_string(), None, Some("b1".to_string()))]
    );
}

#[test]
fn changes_count_additions_removals_and_bumps_once_across_manifests() {
    let log = "\u{1}c4\u{1f}400\u{1f}Bob\u{1f}bob@example.com\n\n:100644 000000 a2 0000000000000000000000000000000000000000 D\ta/package.json\n\u{1}c3\u{1f}300\u{1f}dependabot[bot]\u{1f}bot@example.com\n\n:100644 100644 a1 a2 M\ta/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 b1 A\tb/package.json\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 a1 A\ta/package.json\n";
    let blobs: HashMap<String, Vec<u8>> = [
        (
            "a1",
            r#"{"name":"a","dependencies":{"react":"^18.0.0","b":"1.0.0"}}"#,
        ),
        (
            "a2",
            r#"{"name":"a","dependencies":{"react":"^19.0.0","b":"1.0.0"}}"#,
        ),
        (
            "b1",
            r#"{"name":"b","dependencies":{"react":"^18.0.0","lodash":"^4"}}"#,
        ),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.as_bytes().to_vec()))
    .collect();
    let own: BTreeSet<(String, String)> = [named("npm", "a"), named("npm", "b")].into();
    let changes = changes_of(&read_log(log), &blobs, &own);
    let shape: Vec<(i64, usize, usize, usize, bool)> = changes
        .iter()
        .map(|c| (c.at, c.added.len(), c.removed.len(), c.bumped.len(), c.bot))
        .collect();
    assert_eq!(
        shape,
        vec![
            (100, 1, 0, 0, false),
            (200, 1, 0, 0, false),
            (300, 0, 0, 1, true),
        ]
    );
    assert_eq!(changes[0].added, vec![named("npm", "react")]);
    assert_eq!(changes[1].added, vec![named("npm", "lodash")]);
}

#[test]
fn a_bump_on_one_branch_after_a_removal_on_another_is_not_an_addition() {
    let log = "\u{1}c3\u{1f}300\u{1f}Bob\u{1f}bob@example.com\n\n:100644 100644 a1 a3 M\ta/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:100644 100644 a1 a2 M\ta/package.json\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 a1 A\ta/package.json\n";
    let blobs: HashMap<String, Vec<u8>> = [
        (
            "a1",
            r#"{"name":"a","dependencies":{"x":"1.0.0","y":"1.0.0"}}"#,
        ),
        ("a2", r#"{"name":"a","dependencies":{"y":"1.0.0"}}"#),
        (
            "a3",
            r#"{"name":"a","dependencies":{"x":"2.0.0","y":"1.0.0"}}"#,
        ),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.as_bytes().to_vec()))
    .collect();
    let own: BTreeSet<(String, String)> = [named("npm", "a")].into();
    let changes = changes_of(&read_log(log), &blobs, &own);
    let shape: Vec<(i64, usize, usize, usize)> = changes
        .iter()
        .map(|c| (c.at, c.added.len(), c.removed.len(), c.bumped.len()))
        .collect();
    assert_eq!(shape, vec![(100, 2, 0, 0), (200, 0, 1, 0), (300, 0, 0, 1)]);
    assert_eq!(changes[2].bumped, vec![named("npm", "x")]);
}
