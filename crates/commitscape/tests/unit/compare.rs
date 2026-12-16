#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::io::Read;
use std::path::PathBuf;

use super::*;
use crate::Local;

const ANCHOR: i64 = 1_764_547_200;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn reference() -> Value {
    let path = root().join("packages/ui/src/compare/fixtures/compare.json");
    serde_json::from_slice(&std::fs::read(path).expect("the compare fixture")).expect("JSON")
}

fn offline() -> Common {
    Common {
        max_changeset_size: None,
        coupling_support: None,
        local: Local {
            cache_dir: None,
            cache_key: None,
            no_cache: true,
            offline: true,
            anchor: Some(ANCHOR),
        },
    }
}

fn fixture(name: &str) -> Target {
    let path = root().join("fixtures").join(name);
    assert!(
        path.exists(),
        "fixture {name} is missing: run `cargo xtask fixtures --force`"
    );
    target(path.to_str().expect("a path")).expect("a target")
}

fn shape(v: &Value) -> Value {
    match v {
        Value::Object(map) => {
            Value::Object(map.iter().map(|(k, v)| (k.clone(), shape(v))).collect())
        }
        Value::Array(items) => Value::Array(items.first().map(shape).into_iter().collect()),
        Value::Null => Value::Null,
        _ => Value::Bool(true),
    }
}

fn keys(v: &Value) -> Vec<String> {
    let mut keys: Vec<String> = v
        .as_object()
        .map(|m| m.keys().cloned().collect())
        .unwrap_or_default();
    keys.sort_unstable();
    keys
}

#[test]
fn a_shared_comparison_opens_with_its_key_holding_the_four_answers_shaped_as_the_site_reads_them() {
    let compared: Vec<Compared> = ["tags", "ownership"]
        .iter()
        .map(|n| compared(&fixture(n), &offline(), None).expect("read"))
        .collect();
    let plain = crate::gzip(bundle(&compared).to_string().as_bytes()).expect("gzipped");
    let locked = share::lock(&[3; 32], &[5; 12], &plain).expect("locked");
    let opened = share::unlock(&[3; 32], &locked).expect("unlocked");
    let mut json = String::new();
    flate2::read::GzDecoder::new(&opened[..])
        .read_to_string(&mut json)
        .expect("gunzipped");
    let back: Value = serde_json::from_str(&json).expect("JSON");
    let reference = reference();
    assert_eq!(back["kind"], "compare");
    let reports = back["reports"].as_array().expect("reports");
    assert_eq!(reports.len(), 2);
    let model = &reference["reports"][0];
    for report in reports {
        assert_eq!(keys(report), keys(model));
        assert_eq!(keys(&report["meta"]), keys(&model["meta"]));
        assert_eq!(keys(&report["data"]), keys(&model["data"]));
        for key in ["/api/stats?", "/api/vitals?", "/api/affiliation?"] {
            let (ours, theirs) = (shape(&report["data"][key]), shape(&model["data"][key]));
            assert_eq!(keys(&ours), keys(&theirs), "{key}");
        }
        assert_eq!(report["data"]["/api/responses?"], Value::Null);
        assert_eq!(
            report["data"]["/api/vitals?"]["months"]
                .as_array()
                .map(Vec::len),
            Some(24)
        );
    }
    assert_eq!(reports[0]["meta"]["name"], "tags");
    let text = serde_json::to_string(&back).expect("text");
    assert!(!text.contains('@'), "no email address: {text}");
}

#[test]
fn a_github_remote_names_the_repository_owner_and_name() {
    let remote = Remote::parse("https://github.com/acme/rockets").expect("a remote");
    let t = Target {
        given: "rockets".into(),
        local: Some(root().join("fixtures/tags")),
        remote: Some(remote),
    };
    let c = compared(&t, &offline(), None).expect("read");
    assert_eq!(c.meta.name, "acme/rockets");
    assert_eq!(
        c.github,
        GitHubAsked::NotAsked("--offline was given".into())
    );
}

#[test]
fn the_table_puts_each_repository_in_a_column_and_marks_the_strongest_of_each_row() {
    let bundle = reference();
    let reports = bundle["reports"].as_array().expect("reports");
    let datas: Vec<(String, BTreeMap<String, Value>)> = reports
        .iter()
        .map(|r| {
            (
                r["meta"]["name"].as_str().expect("a name").to_string(),
                serde_json::from_value(r["data"].clone()).expect("data"),
            )
        })
        .collect();
    let columns: Vec<(&str, Data<'_>)> = datas.iter().map(|(n, d)| (n.as_str(), d)).collect();
    let drawn = table(&columns, 100);
    assert!(drawn.lines().all(|l| l.chars().count() <= 100), "{drawn}");
    assert_eq!(drawn, SNAPSHOT, "\n{drawn}");
}

#[test]
fn four_columns_fit_a_hundred_characters() {
    let bundle = reference();
    let data: BTreeMap<String, Value> =
        serde_json::from_value(bundle["reports"][0]["data"].clone()).expect("data");
    let names = [
        "acme/rockets",
        "acme/fuel-and-a-very-long-name",
        "c/d",
        "e/f",
    ];
    let columns: Vec<(&str, Data<'_>)> = names.iter().map(|n| (*n, &data)).collect();
    let drawn = table(&columns, 100);
    assert!(drawn.lines().all(|l| l.chars().count() <= 100), "{drawn}");
}

#[test]
fn the_strongest_is_the_best_known_number_and_none_for_a_tie_or_no_ranking() {
    let n = |n: Option<f64>| value("x", None, n);
    assert_eq!(
        strongest(
            &[n(Some(3.0)), n(Some(5.0)), n(Some(5.0))],
            Some(Better::Higher)
        ),
        vec![1, 2]
    );
    assert_eq!(
        strongest(&[n(Some(3.0)), n(Some(5.0)), n(None)], Some(Better::Lower)),
        vec![0]
    );
    assert!(strongest(&[n(Some(4.0)), n(Some(4.0))], Some(Better::Higher)).is_empty());
    assert!(strongest(
        &[n(Some(4.0)), Cell::Note(NOT_ASKED.into())],
        Some(Better::Higher)
    )
    .is_empty());
    assert!(strongest(&[n(Some(1.0)), n(Some(2.0))], None).is_empty());
}

#[test]
fn a_wrong_number_of_repositories_says_how_many_it_takes() {
    assert_eq!(
        WrongCount(1).to_string(),
        "compare takes 2 to 4 repositories, and 1 was given"
    );
    assert_eq!(
        WrongCount(5).to_string(),
        "compare takes 2 to 4 repositories, and 5 were given"
    );
}

#[test]
fn the_explanation_says_what_is_uploaded_and_what_github_is_asked() {
    let a = Remote::parse("https://github.com/acme/rockets").expect("a remote");
    let b = Remote::parse("https://github.com/acme/fuel").expect("a remote");
    let asked = asks_github(&[&a, &b], true, false).expect("asked");
    assert!(asked.contains("acme/rockets, acme/fuel"), "{asked}");
    assert!(asked.contains("your GitHub token"), "{asked}");
    let text = explain(
        &["acme/rockets".into(), "acme/fuel".into()],
        "https://example.com",
        9,
        Some(&asked),
    );
    assert!(text.contains("No email addresses"), "{text}");
    assert!(text.contains("works for 9 hours"), "{text}");
    assert!(text.ends_with(&asked), "{text}");
    assert!(asks_github(&[&a], false, false)
        .expect("said")
        .contains("not asked"));
    assert!(asks_github(&[], true, true)
        .expect("said")
        .contains("--offline"));
    assert_eq!(asks_github(&[], true, false), None);
}

const SNAPSHOT: &str = include_str!("compare-table.txt");
