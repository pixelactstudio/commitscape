#![allow(clippy::expect_used)]

mod support;

use commitscape_metrics::{Analysis, Options, Window, ON_MAINLINE};
use support::{c, h, index, DAY, EPOCH};

const ON: u8 = ON_MAINLINE;

fn stray() -> commitscape_core::Index {
    index(
        &[
            c(0, "alice@x.org", &["a.rs"]),
            c(1, "alice@x.org", &["a.rs"]),
            c(2, "carol@x.org", &["w.rs"]),
            c(3, "bob@x.org", &["n.rs"]),
            c(4, "alice@x.org", &["a.rs"]),
            c(5, "bob@x.org", &["n.rs"]),
        ],
        &[h("a.rs", 10, 1), h("n.rs", 5, 1)],
    )
}

const BITS: [u8; 6] = [ON, ON, 0, 0, ON, ON];

fn names(a: &Analysis<'_>) -> Vec<(String, u32)> {
    a.contributors()
        .iter()
        .map(|c| {
            let name = a
                .index()
                .authors
                .get(c.author)
                .map(|p| p.email.to_string())
                .unwrap_or_default();
            (name, c.commits)
        })
        .collect()
}

#[test]
fn only_the_commits_the_default_branch_reaches_are_counted() {
    let idx = stray();
    let anchor = EPOCH + 5 * DAY + 3600;
    let a = Analysis::on(&idx, &BITS, Window::all(anchor), Options::default());
    assert_eq!(a.commits().in_window, 4);
    assert_eq!(a.commits().counted, 4);
    assert_eq!(a.window_commits().count(), 4);
    let n = idx.paths.get(b"n.rs").expect("n.rs");
    let w = idx.paths.get(b"w.rs").expect("w.rs");
    assert_eq!(a.churn_of(n), 1, "the rebased copy, not the original");
    assert_eq!(a.churn_of(w), 0, "the unmerged branch's file");
    assert_eq!(
        names(&a),
        vec![("alice@x.org".to_string(), 3), ("bob@x.org".to_string(), 1)]
    );
    let t = a.totals();
    assert_eq!((t.commits, t.merges, t.people), (4, 0, 2));
    assert_eq!((t.off_mainline_commits, t.off_mainline_people), (2, 1));
    assert_eq!(t.first_commit, Some(EPOCH));
    assert_eq!(t.last_commit, Some(EPOCH + 5 * DAY));
    let history = a.history_of(n).expect("n.rs was changed on the Mainline");
    assert_eq!(
        (history.first_seen, history.last_touched),
        (EPOCH + 5 * DAY, EPOCH + 5 * DAY)
    );
    assert_eq!(a.history_of(w), None);
    let last_week = Analysis::on(&idx, &BITS, Window::last(2, anchor), Options::default());
    assert_eq!(last_week.commits().counted, 2);
}

#[test]
fn with_no_mainline_known_every_commit_is_counted() {
    let idx = stray();
    let anchor = EPOCH + 5 * DAY + 3600;
    for bits in [&[][..], &[0u8; 6][..]] {
        let a = Analysis::on(&idx, bits, Window::all(anchor), Options::default());
        assert_eq!(a.commits().counted, 6);
        let n = idx.paths.get(b"n.rs").expect("n.rs");
        assert_eq!(a.churn_of(n), 2);
        assert_eq!(a.history_of(n).map(|h| h.first_seen), Some(EPOCH + 3 * DAY));
        let t = a.totals();
        assert_eq!((t.commits, t.people), (6, 3));
        assert_eq!((t.off_mainline_commits, t.off_mainline_people), (0, 0));
    }
}
