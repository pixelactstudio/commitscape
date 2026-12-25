#![allow(clippy::expect_used, clippy::indexing_slicing)]

use commitscape_forge::manifests::{compare_versions, version_core};
use commitscape_forge::registry::{
    ask_each, crate_from, crate_licence, crates_from, github_of, go_deprecated, go_deprecation,
    go_from, go_versions, index_from, index_path, instant, is_prerelease, maven_from,
    newest_stable, npm_downloads, npm_downloads_of, npm_from, nuget_from, packagist_from,
    pypi_from, rubygems_from, Published, RegistryError, Throttle,
};
use commitscape_forge::{Host, Remote};

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/registry/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("fixture")
}

fn github(owner: &str, name: &str) -> Option<Remote> {
    Some(Remote {
        host: Host::GitHub,
        owner: owner.to_string(),
        name: name.to_string(),
    })
}

#[test]
fn registry_times_read_fractions_and_offsets() {
    assert_eq!(instant("2024-01-01T00:00:00Z"), Some(1_704_067_200));
    assert_eq!(instant("2024-01-01T00:00:00.123Z"), Some(1_704_067_200));
    assert_eq!(
        instant("2024-01-01T00:00:00.123456+00:00"),
        Some(1_704_067_200)
    );
    assert_eq!(instant("2024-01-01T02:00:00+02:00"), Some(1_704_067_200));
    assert_eq!(instant("2023-12-31T22:00:00-02:00"), Some(1_704_067_200));
    assert_eq!(instant("2024-01-01"), None);
    assert_eq!(instant("yesterday"), None);
}

#[test]
fn repository_urls_are_cut_to_a_github_owner_and_name() {
    for url in [
        "git+https://github.com/TanStack/query.git",
        "git+ssh://git@github.com/TanStack/query.git",
        "https://github.com/TanStack/query/tree/main/packages/query-core",
        "https://github.com/TanStack/query#readme",
        "github:TanStack/query",
        "TanStack/query",
        "git@github.com:TanStack/query.git",
        "github.com/TanStack/query",
        "https://www.github.com/TanStack/query",
        "ssh://git@github.com:22/TanStack/query.git",
    ] {
        assert_eq!(github_of(url), github("TanStack", "query"), "{url}");
    }
    for url in [
        "https://gitlab.com/acme/rocket",
        "https://tanstack.com/query",
        "https://notgithub.com/TanStack/query",
        "https://docs.github.com/en/rest",
        "https://github.com/sponsors/tannerlinsley",
        "https://github.com/orgs/TanStack/projects/1",
        "https://github.com/TanStack",
        "",
    ] {
        assert_eq!(github_of(url), None, "{url}");
    }
}

#[test]
fn npm_gives_the_latest_version_its_date_and_repository() {
    let p = npm_from(&fixture("npm-query-core.json")).expect("npm");
    assert_eq!(p.latest.as_deref(), Some("5.108.6"));
    assert_eq!(p.latest_at, instant("2026-12-06T10:27:44.729Z"));
    assert!(!p.deprecated);
    assert_eq!(p.repo, github("TanStack", "query"));
}

#[test]
fn npm_dates_the_latest_version_by_its_publish_not_the_last_metadata_change() {
    let p = npm_from(&fixture("npm-once.json")).expect("npm");
    assert_eq!(p.latest.as_deref(), Some("1.4.0"));
    assert_eq!(p.latest_at, instant("2016-09-06T21:11:09.367Z"));
    assert_eq!(p.repo, github("isaacs", "once"));
}

#[test]
fn npm_marks_a_deprecated_package() {
    let p = npm_from(&fixture("npm-left-pad.json")).expect("npm");
    assert_eq!(p.latest.as_deref(), Some("1.3.0"));
    assert_eq!(p.latest_at, instant("2018-04-09T01:10:45.796Z"));
    assert!(p.deprecated);
    assert_eq!(p.repo, github("stevemao", "left-pad"));
}

#[test]
fn crates_io_gives_the_max_stable_version_and_when_it_was_published() {
    let p = crates_from(&fixture("crates-itoa.json")).expect("crates.io");
    assert_eq!(p.latest.as_deref(), Some("1.0.19"));
    assert_eq!(p.latest_at, instant("2026-11-09T01:42:29Z"));
    assert!(!p.deprecated);
    assert_eq!(p.repo, github("dtolnay", "itoa"));
    assert!(matches!(
        crates_from(&fixture("crates-not-found.json")),
        Err(RegistryError::Unreadable(_))
    ));
}

#[test]
fn the_list_and_the_index_say_what_a_crates_own_page_says() {
    let whole = crates_from(&fixture("crates-itoa-whole.json")).expect("its page");
    let list: serde_json::Value =
        serde_json::from_slice(&fixture("crates-itoa-ids.json")).expect("a list");
    let index = index_from(&fixture("crates-itoa-index.txt")).expect("its index");
    assert_eq!(index.len(), 38);
    let licence = whole.licence.clone();
    assert_eq!(licence.as_deref(), Some("MIT OR Apache-2.0"));
    assert_eq!(crate_from(&list["crates"][0], &index, licence), whole);
}

#[test]
fn a_yanked_version_is_not_listed_but_still_dates_the_latest() {
    let index = index_from(
        b"{\"vers\":\"1.0.0\",\"yanked\":false,\"pubtime\":\"2024-01-01T00:00:00Z\"}\n{\"vers\":\"1.1.0\",\"yanked\":true,\"pubtime\":\"2024-02-01T00:00:00Z\"}\n",
    )
    .expect("an index");
    let krate = serde_json::json!({ "max_stable_version": null, "max_version": "1.1.0" });
    let p = crate_from(&krate, &index, None);
    assert_eq!(p.latest_at, instant("2024-02-01T00:00:00Z"));
    let listed: Vec<&str> = p.versions.iter().map(|v| v.version.as_str()).collect();
    assert_eq!(listed, ["1.0.0"]);
}

#[test]
fn a_crates_file_in_the_index_is_found_by_the_length_of_its_name() {
    for (name, path) in [
        ("a", "1/a"),
        ("cc", "2/cc"),
        ("syn", "3/s/syn"),
        ("rand", "ra/nd/rand"),
        ("Inflector", "in/fl/inflector"),
    ] {
        assert_eq!(index_path(name), path);
    }
}

fn crate_file(files: &[(&str, &str)]) -> Vec<u8> {
    use std::io::Write;
    let mut out = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    for (name, body) in files {
        let mut header = [0u8; 512];
        header[..name.len()].copy_from_slice(name.as_bytes());
        header[124..135].copy_from_slice(format!("{:011o}", body.len()).as_bytes());
        out.write_all(&header).expect("a header");
        let mut body = body.as_bytes().to_vec();
        body.resize(body.len().next_multiple_of(512), 0);
        out.write_all(&body).expect("a file");
    }
    out.finish().expect("an archive")
}

#[test]
fn a_crates_licence_is_read_from_the_start_of_its_file() {
    let lock = "x".repeat(700);
    let of = |manifest: &str| {
        crate_licence(&crate_file(&[
            ("a-1.0.0/Cargo.lock", &lock),
            ("a-1.0.0/Cargo.toml", manifest),
        ]))
        .expect("a licence")
    };
    assert_eq!(
        of("[package]\nname = 'a'\nlicense = 'MIT/Apache-2.0'\n").as_deref(),
        Some("MIT/Apache-2.0")
    );
    assert_eq!(
        of("[package]\nname = 'a'\nlicense-file = 'LICENCE'\n").as_deref(),
        Some("non-standard")
    );
    assert_eq!(of("[package]\nname = 'a'\n"), None);
    let whole = crate_file(&[
        ("a-1.0.0/Cargo.lock", &lock),
        ("a-1.0.0/Cargo.toml", "[package]\nlicense = 'MIT'\n"),
    ]);
    assert!(crate_licence(&whole[..whole.len() / 2]).is_err());
    assert!(crate_licence(&crate_file(&[("a-1.0.0/src/lib.rs", "")])).is_err());
}

#[test]
fn npm_downloads_are_read_for_many_packages_or_one() {
    let many = br#"{"react":{"downloads":3,"package":"react"},"gone":null,"left-pad":{"downloads":1,"package":"left-pad"}}"#;
    let mut found: Vec<(String, u64)> = npm_downloads_of(many).into_iter().collect();
    found.sort();
    assert_eq!(
        found,
        [("left-pad".to_string(), 1), ("react".to_string(), 3)]
    );
    let one = br#"{"downloads":7,"start":"2026-12-17","end":"2026-12-23","package":"@babel/core"}"#;
    assert_eq!(npm_downloads_of(one).get("@babel/core"), Some(&7));
    assert!(npm_downloads_of(br#"{"error":"package x not found"}"#).is_empty());
}

#[test]
fn the_go_proxy_gives_the_version_time_origin_and_deprecation() {
    let mod_file = fixture("go-protobuf.mod");
    let p = go_from(
        "github.com/golang/protobuf",
        &fixture("go-protobuf-latest.json"),
        Some(&mod_file),
    )
    .expect("go");
    assert_eq!(p.latest.as_deref(), Some("v1.5.4"));
    assert_eq!(p.latest_at, instant("2024-03-06T06:45:40Z"));
    assert!(p.deprecated);
    assert_eq!(p.repo, github("golang", "protobuf"));

    let p = go_from(
        "github.com/pkg/errors",
        &fixture("go-errors-latest.json"),
        None,
    )
    .expect("go");
    assert_eq!(p.latest.as_deref(), Some("v0.9.1"));
    assert!(!p.deprecated);
    assert_eq!(p.repo, github("pkg", "errors"));

    let p = go_from(
        "golang.org/x/sys",
        br#"{"Version":"v0.27.0","Time":"2024-11-04T16:03:34Z"}"#,
        None,
    )
    .expect("go");
    assert_eq!(p.repo, None);
}

#[test]
fn a_deprecated_comment_counts_only_on_the_module_line() {
    assert!(go_deprecated(
        "// Deprecated: use v2.\nmodule x\n\ngo 1.21\n"
    ));
    assert!(go_deprecated("module x // Deprecated: use v2.\n"));
    assert!(!go_deprecated(
        "module x\n\ngo 1.21\n\n// Deprecated: not the module\n"
    ));
    assert!(!go_deprecated("module x\n"));
}

#[test]
fn pypi_gives_the_version_upload_time_and_source() {
    let p = pypi_from(&fixture("pypi-requests.json")).expect("pypi");
    assert_eq!(p.latest.as_deref(), Some("2.34.2"));
    assert_eq!(p.latest_at, instant("2026-05-14T19:25:26Z"));
    assert!(!p.deprecated);
    assert_eq!(p.repo, github("psf", "requests"));
}

#[test]
fn pypi_counts_the_inactive_classifier_as_deprecated() {
    let p = pypi_from(&fixture("pypi-oauth2client.json")).expect("pypi");
    assert!(p.deprecated);
    assert_eq!(p.repo, github("google", "oauth2client"));
}

#[test]
fn unreadable_answers_are_typed_errors() {
    assert!(matches!(
        pypi_from(b"<html>"),
        Err(RegistryError::Unreadable(_))
    ));
    assert!(matches!(
        npm_from(b"nope"),
        Err(RegistryError::Unreadable(_))
    ));
}

#[test]
fn a_bad_moment_is_asked_about_again_and_loses_nothing() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;
    let waits = [Duration::ZERO; 2];
    let asked = AtomicUsize::new(0);
    let answers = ask_each(30, &waits, |i| {
        if asked.fetch_add(1, Ordering::Relaxed) < 30 && i % 3 != 0 {
            return Err(RegistryError::Status(429));
        }
        match i {
            6 => Err(RegistryError::NotFound("six".into())),
            _ => Ok(i),
        }
    });
    assert_eq!(asked.load(Ordering::Relaxed), 50);
    for (i, answer) in answers.iter().enumerate() {
        assert_eq!(answer.as_ref().ok().copied(), (i != 6).then_some(i));
    }
    let down = ask_each(3, &waits, |_| -> Result<(), _> {
        Err(RegistryError::Failed("no route".into()))
    });
    assert!(down.iter().all(Result::is_err));
    assert!(!RegistryError::Status(403).passing());
}

#[test]
fn the_throttle_spaces_turns_by_its_gap_from_any_start() {
    let gap = std::time::Duration::from_secs(1);
    let throttle = Throttle::new(gap);
    let start = std::time::Instant::now();
    assert_eq!(throttle.reserve(start), std::time::Duration::ZERO);
    assert_eq!(throttle.reserve(start), gap);
    assert_eq!(throttle.reserve(start), gap * 2);
    let later = start + std::time::Duration::from_millis(2500);
    assert_eq!(
        throttle.reserve(later),
        std::time::Duration::from_millis(500)
    );
    let idle = start + std::time::Duration::from_secs(10);
    assert_eq!(throttle.reserve(idle), std::time::Duration::ZERO);
    assert_eq!(throttle.reserve(idle), gap);
}

#[test]
fn npm_lists_every_version_with_its_date_and_gives_the_licence_and_deprecation() {
    let p = npm_from(&fixture("npm-left-pad.json")).expect("npm");
    let listed: Vec<(&str, Option<i64>)> = p
        .versions
        .iter()
        .map(|v| (v.version.as_str(), v.at))
        .collect();
    assert_eq!(
        listed,
        vec![
            ("1.2.0", instant("2017-11-17T05:48:38.934Z")),
            ("1.3.0", instant("2018-04-09T01:10:45.796Z")),
        ]
    );
    assert_eq!(
        p.deprecation.as_deref(),
        Some("use String.prototype.padStart()")
    );
    let licensed = npm_from(
        br#"{"dist-tags":{"latest":"1.0.0"},"time":{},"versions":{"1.0.0":{"license":{"type":"ISC"}}}}"#,
    )
    .expect("npm");
    assert_eq!(licensed.licence.as_deref(), Some("ISC"));
    assert_eq!(
        npm_downloads(br#"{"downloads":1234,"package":"x"}"#),
        Some(1234)
    );
}

#[test]
fn crates_io_gives_the_licence_recent_downloads_and_unyanked_versions() {
    let p = crates_from(&fixture("crates-itoa.json")).expect("crates.io");
    assert_eq!(p.licence.as_deref(), Some("MIT OR Apache-2.0"));
    assert_eq!(p.downloads, Some(501_732_853));
    assert_eq!(p.downloads_days, Some(90));
    assert_eq!(
        p.versions.last().map(|v| v.version.as_str()),
        Some("1.0.19")
    );
}

#[test]
fn pypi_gives_its_licence_and_release_dates() {
    let p = pypi_from(&fixture("pypi-requests.json")).expect("pypi");
    assert_eq!(p.licence.as_deref(), Some("Apache-2.0"));
    assert_eq!(p.versions.len(), 1);
    assert_eq!(p.versions.first().and_then(|v| v.at), p.latest_at);
}

#[test]
fn versions_compare_by_release_then_stable_after_its_pre_releases() {
    use std::cmp::Ordering::{Greater, Less};
    assert_eq!(version_core("v4.8.0-rc.2"), vec![4, 8]);
    assert_eq!(version_core("1.0rc1"), vec![1]);
    assert_eq!(compare_versions("4.8.0-rc.2", "4.7.0"), Greater);
    assert_eq!(compare_versions("4.8.0-rc.2", "4.8.0"), Less);
    assert_eq!(compare_versions("1.10.0", "1.9.9"), Greater);
    assert_eq!(compare_versions("v1.2", "1.2.0"), std::cmp::Ordering::Equal);
    for pre in [
        "4.8.0-rc.2",
        "19.0.0-canary-abc",
        "2.0.0b1",
        "1.0.0-alpha",
        "3.0.0-M1",
        "1.0-SNAPSHOT",
    ] {
        assert!(is_prerelease(pre), "{pre}");
    }
    for stable in [
        "4.7.0",
        "33.0.0-jre",
        "5.3.31.RELEASE",
        "v1.2.3",
        "2.0.0.Final",
    ] {
        assert!(!is_prerelease(stable), "{stable}");
    }
    let versions: Vec<Published> = ["1.0.0", "2.0.0-beta.1", "1.5.0"]
        .iter()
        .map(|v| Published {
            version: v.to_string(),
            at: None,
        })
        .collect();
    assert_eq!(
        newest_stable(&versions).map(|v| v.version.as_str()),
        Some("1.5.0")
    );
}

#[test]
fn the_go_proxy_lists_versions_and_gives_the_deprecation_message() {
    let listed: Vec<String> = go_versions("v1.10.0\nv1.2.0\nv1.9.1\n")
        .into_iter()
        .map(|v| v.version)
        .collect();
    assert_eq!(listed, ["v1.2.0", "v1.9.1", "v1.10.0"]);
    assert_eq!(
        go_deprecation("// Deprecated: use google.golang.org/protobuf.\nmodule x\n").as_deref(),
        Some("use google.golang.org/protobuf.")
    );
}

#[test]
fn rubygems_gives_versions_licences_and_the_source_repository() {
    let gem = br#"{"name":"rails","version":"7.1.3","licenses":["MIT"],"source_code_uri":"https://github.com/rails/rails/tree/v7.1.3","homepage_uri":"https://rubyonrails.org"}"#;
    let versions = br#"[{"number":"7.1.3","created_at":"2024-01-16T22:54:12.123Z","prerelease":false},{"number":"7.2.0.beta1","created_at":"2024-05-29T00:00:00.000Z","prerelease":true},{"number":"7.0.0","created_at":"2021-12-15T00:00:00.000Z","prerelease":false}]"#;
    let p = rubygems_from(gem, versions).expect("rubygems");
    assert_eq!(p.latest.as_deref(), Some("7.1.3"));
    assert_eq!(p.latest_at, instant("2024-01-16T22:54:12.123Z"));
    assert_eq!(p.licence.as_deref(), Some("MIT"));
    assert_eq!(p.repo, github("rails", "rails"));
    assert_eq!(p.versions.len(), 3);
}

#[test]
fn packagist_marks_abandoned_packages_and_leaves_out_dev_branches() {
    let body = br#"{"package":{"name":"acme/old","repository":"https://github.com/acme/old","abandoned":"acme/new","downloads":{"monthly":42},"versions":{"dev-main":{"version":"dev-main","time":"2025-01-01T00:00:00+00:00"},"v2.0.0":{"version":"v2.0.0","time":"2024-01-01T00:00:00+00:00","license":["MIT"]},"v1.0.0":{"version":"v1.0.0","time":"2020-01-01T00:00:00+00:00"},"v3.0.0-beta1":{"version":"v3.0.0-beta1","time":"2024-06-01T00:00:00+00:00"}}}}"#;
    let p = packagist_from(body).expect("packagist");
    assert_eq!(p.latest.as_deref(), Some("2.0.0"));
    assert_eq!(p.latest_at, instant("2024-01-01T00:00:00Z"));
    assert!(p.deprecated);
    assert_eq!(
        p.deprecation.as_deref(),
        Some("Abandoned; use acme/new instead")
    );
    assert_eq!(p.licence.as_deref(), Some("MIT"));
    assert_eq!((p.downloads, p.downloads_days), (Some(42), Some(30)));
    assert_eq!(p.versions.len(), 3);
    assert_eq!(p.repo, github("acme", "old"));
}

#[test]
fn nuget_reads_inline_and_fetched_pages_and_skips_unlisted_versions() {
    let index = br#"{"items":[{"@id":"https://api.nuget.org/p1.json","items":[{"catalogEntry":{"version":"12.0.1","published":"2019-01-01T00:00:00+00:00","listed":true}},{"catalogEntry":{"version":"12.0.2","published":"1900-01-01T00:00:00+00:00","listed":false}}]},{"@id":"https://api.nuget.org/p2.json"}]}"#;
    let page = br#"{"items":[{"catalogEntry":{"version":"13.0.3","published":"2023-03-08T07:42:54.647+00:00","licenseExpression":"MIT","projectUrl":"https://github.com/JamesNK/Newtonsoft.Json","deprecation":{"reasons":["Legacy"]}}}]}"#.to_vec();
    let p = nuget_from(index, &[page]).expect("nuget");
    assert_eq!(p.latest.as_deref(), Some("13.0.3"));
    assert_eq!(p.latest_at, instant("2023-03-08T07:42:54Z"));
    assert_eq!(p.licence.as_deref(), Some("MIT"));
    assert_eq!(p.deprecation.as_deref(), Some("Legacy"));
    assert_eq!(p.versions.len(), 2);
    assert_eq!(p.repo, github("JamesNK", "Newtonsoft.Json"));
}

#[test]
fn maven_reads_the_release_its_versions_and_the_pom_licence_and_scm() {
    let meta = b"<metadata><groupId>junit</groupId><artifactId>junit</artifactId><versioning><latest>4.13.2</latest><release>4.13.2</release><versions><version>4.12</version><version>4.13.2</version><version>4.13-beta-1</version></versions><lastUpdated>20210213164433</lastUpdated></versioning></metadata>";
    let pom = b"<project><licenses><license><name>Eclipse Public License 1.0</name></license></licenses><scm><connection>scm:git:git://github.com/junit-team/junit4.git</connection><url>https://github.com/junit-team/junit4</url></scm></project>";
    let p = maven_from(meta, Some(pom)).expect("maven");
    assert_eq!(p.latest.as_deref(), Some("4.13.2"));
    assert_eq!(p.latest_at, instant("2021-02-13T16:44:33Z"));
    assert_eq!(p.licence.as_deref(), Some("Eclipse Public License 1.0"));
    assert_eq!(p.repo, github("junit-team", "junit4"));
    assert_eq!(p.versions.len(), 3);
    assert!(matches!(
        maven_from(b"<html>", None),
        Err(RegistryError::Unreadable(_))
    ));
}
