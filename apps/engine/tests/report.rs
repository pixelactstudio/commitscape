#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

mod common;

use commitscape_metrics::Span;
use commitscape_report::sections::{releases, GATHERED_KEYS, HEAD_KEYS, UNWINDOWED, WINDOWED};
use serde_json::{json, Map, Value};

const FIXTURES: &[&str] = &[
    "linear",
    "coupling",
    "ownership",
    "renames",
    "bulk",
    "merges",
    "conflict",
    "rhythm",
    "lines",
    "survival",
    "tags",
    "crafted",
];

fn params_of(query: &str) -> Value {
    let mut params = Map::new();
    for (k, v) in url::form_urlencoded::parse(query.as_bytes()) {
        params.insert(k.into_owned(), Value::String(v.into_owned()));
    }
    Value::Object(params)
}

async fn compare(fixture: &str) {
    let mut read = common::read(&common::fixture(fixture), true, None, 0);
    read.anchor = read.index.span.newest.unwrap_or(0) + 36 * 3600;
    let written: Value =
        serde_json::from_str(&commitscape_report::report::write(read.report(), false).report)
            .unwrap();
    let key = format!("packs/report/{fixture}.pack");
    let served = common::serve(&[(&key, &read.pack())]).await;
    let data = written["data"].as_object().unwrap();
    for path in UNWINDOWED
        .iter()
        .filter(|p| {
            **p != releases::PATH
                && **p != releases::RELEASED_PATH
                && **p != releases::COMMITS_PATH
        })
    {
        assert!(
            data.contains_key(&format!("{path}?")),
            "{fixture}: the Report has no {path}?"
        );
    }
    if fixture == "tags" {
        assert!(
            data.contains_key("/api/release?base=v1.0.0&tag=v1.1.0"),
            "tags: the Report has no release of v1.1.0"
        );
        assert!(
            data.contains_key("/api/release/commits?base=v1.0.0&tag=v1.1.0"),
            "tags: the Report has no commits of v1.1.0"
        );
        assert!(
            data.keys().any(|k| k.starts_with("/api/released?sha=")),
            "tags: the Report says no commit's first release"
        );
    }
    for path in WINDOWED {
        for span in Span::EVERY {
            assert!(
                data.contains_key(&format!("{path}?window={}", span.label())),
                "{fixture}: the Report has no {path} for {}",
                span.label()
            );
        }
    }
    let mut asked = 0;
    let mut differences = Vec::new();
    for (question, want) in data {
        if question.starts_with("/api/commits")
            || HEAD_KEYS.contains(&question.as_str())
            || GATHERED_KEYS.contains(&question.as_str())
        {
            continue;
        }
        let (path, query) = question.split_once('?').unwrap_or((question, ""));
        let mut params = params_of(query);
        if path == releases::LIST_PATH {
            for (k, v) in [
                ("top", "1000"),
                ("family", "all"),
                ("channel", "all"),
                ("line", "all"),
            ] {
                params[k] = json!(v);
            }
        }
        let got = served
            .post(
                "/v1/answer",
                &json!({ "pack": key, "path": path, "params": params }),
            )
            .await
            .unwrap();
        asked += 1;
        let mut want = want.clone();
        if let Some(tags) = want.get_mut("tags").and_then(|t| t.as_array_mut()) {
            for row in tags.iter_mut().filter_map(|r| r.as_object_mut()) {
                row.remove("detail");
            }
        }
        if let Some(d) = common::difference(&got, &want, question) {
            differences.push(d);
        }
    }
    let stats = served
        .post("/v1/answer", &json!({ "pack": key, "path": "/api/stats" }))
        .await
        .unwrap();
    if let Some(d) = common::difference(&stats, &written["stats"], "stats") {
        differences.push(d);
    }
    assert!(asked > 8, "{fixture}: only {asked} answers in the Report");
    assert!(
        differences.is_empty(),
        "{fixture}: {} answers differ from the Report's:\n{}",
        differences.len(),
        differences
            .iter()
            .take(8)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_engine_answers_what_the_report_holds_for_its_windows() {
    for fixture in FIXTURES {
        compare(fixture).await;
    }
}
