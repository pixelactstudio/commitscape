#![allow(clippy::expect_used)]

use commitscape_forge::manifests::Ecosystem;
use commitscape_forge::osv::{advisory_from, batch_body, batch_ids, cvss3_score, Query};
use commitscape_forge::registry::instant;

#[test]
fn the_batch_sends_only_ecosystem_name_and_version() {
    let body = batch_body(&[Query {
        ecosystem: Ecosystem::Cargo,
        name: "time".into(),
        version: "0.1.45".into(),
    }]);
    assert_eq!(
        body,
        serde_json::json!({"queries": [{"package": {"ecosystem": "crates.io", "name": "time"}, "version": "0.1.45"}]})
    );
    let ids = batch_ids(
        br#"{"results":[{"vulns":[{"id":"GHSA-wcg3-cvx6-7396","modified":"2024-01-01T00:00:00Z"}]},{}]}"#,
        2,
    )
    .expect("ids");
    assert_eq!(ids, vec![vec!["GHSA-wcg3-cvx6-7396".to_string()], vec![]]);
}

#[test]
fn cvss3_vectors_score_as_the_specification_does() {
    assert_eq!(
        cvss3_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
        Some(9.8)
    );
    assert_eq!(
        cvss3_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"),
        Some(6.1)
    );
    assert_eq!(
        cvss3_score("CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:N/I:N/A:L"),
        Some(1.8)
    );
    assert_eq!(
        cvss3_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N"),
        Some(0.0)
    );
    assert_eq!(
        cvss3_score("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"),
        None
    );
}

#[test]
fn an_advisory_gives_its_severity_and_the_fix_for_the_version_in_use() {
    let body = br#"{
      "id": "GHSA-wcg3-cvx6-7396",
      "summary": "Segmentation fault in time",
      "aliases": ["CVE-2020-26235"],
      "published": "2021-08-25T20:56:46Z",
      "database_specific": {"severity": "MODERATE"},
      "severity": [{"type": "CVSS_V3", "score": "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H"}],
      "affected": [{
        "package": {"ecosystem": "crates.io", "name": "time"},
        "ranges": [{"type": "SEMVER", "events": [{"introduced": "0.1.0"}, {"fixed": "0.1.44"}, {"introduced": "0.2.0"}, {"fixed": "0.2.23"}]}]
      }]
    }"#;
    let a = advisory_from(body).expect("advisory");
    assert_eq!(a.severity.as_deref(), Some("medium"));
    assert_eq!(a.score, Some(5.9));
    assert_eq!(a.aliases, ["CVE-2020-26235"]);
    assert_eq!(a.published, instant("2021-08-25T20:56:46Z"));
    assert_eq!(
        a.fixed_for(Ecosystem::Cargo, "time", "0.2.7").as_deref(),
        Some("0.2.23")
    );
    assert_eq!(
        a.fixed_for(Ecosystem::Cargo, "time", "0.1.43").as_deref(),
        Some("0.1.44")
    );
    assert_eq!(a.fixed_for(Ecosystem::Npm, "time", "0.2.7"), None);
    let scored = advisory_from(
        br#"{"id":"GO-2024-0001","severity":[{"type":"CVSS_V3","score":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}],"affected":[]}"#,
    )
    .expect("advisory");
    assert_eq!(scored.severity.as_deref(), Some("critical"));
    let bare = advisory_from(br#"{"id":"PYSEC-1"}"#).expect("advisory");
    assert_eq!((bare.severity, bare.score), (None, None));
}
