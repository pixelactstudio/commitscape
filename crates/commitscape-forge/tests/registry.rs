#![allow(clippy::expect_used)]

use commitscape_forge::registry::{
    crates_from, github_of, go_deprecated, go_from, instant, npm_from, pypi_from, RegistryError,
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
    ] {
        assert_eq!(github_of(url), github("TanStack", "query"), "{url}");
    }
    for url in [
        "https://gitlab.com/acme/rocket",
        "https://tanstack.com/query",
        "",
    ] {
        assert_eq!(github_of(url), None, "{url}");
    }
}

#[test]
fn npm_gives_the_latest_version_its_date_and_repository() {
    let p = npm_from(
        &fixture("npm-query-core.json"),
        &fixture("npm-query-core-latest.json"),
    )
    .expect("npm");
    assert_eq!(p.latest.as_deref(), Some("5.108.6"));
    assert_eq!(p.latest_at, instant("2026-12-06T10:27:45.120Z"));
    assert!(!p.deprecated);
    assert_eq!(p.repo, github("TanStack", "query"));
}

#[test]
fn npm_marks_a_deprecated_package() {
    let p = npm_from(
        &fixture("npm-left-pad.json"),
        &fixture("npm-left-pad-latest.json"),
    )
    .expect("npm");
    assert_eq!(p.latest.as_deref(), Some("1.3.0"));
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
        npm_from(b"{}", b"nope"),
        Err(RegistryError::Unreadable(_))
    ));
}
