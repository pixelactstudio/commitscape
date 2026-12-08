use super::*;

const KEY: [u8; 32] = [7; 32];
const NONCE: [u8; 12] = [9; 12];

#[test]
fn a_locked_report_opens_with_its_key_and_fails_when_changed() {
    let locked = lock(&KEY, &NONCE, b"the report").expect("locked");
    assert_eq!(
        base64url(&locked),
        "CQkJCQkJCQkJCQkJU-3htMyVsQ7SFiW449uUXvmxSiSw7zwauAA"
    );
    assert_eq!(unlock(&KEY, &locked).as_deref(), Some(&b"the report"[..]));
    let mut tampered = locked.clone();
    if let Some(b) = tampered.last_mut() {
        *b ^= 1;
    }
    assert_eq!(unlock(&KEY, &tampered), None);
    assert_eq!(unlock(&[8; 32], &locked), None);
}

#[test]
fn the_delete_token_comes_from_the_key() {
    assert_eq!(
        delete_token(&KEY),
        "78UF_u01KXZi-HTDpVBCbJQpmn87MYkNQr9hvL4_6-g"
    );
}

#[cfg(unix)]
#[test]
fn the_list_of_links_is_readable_only_by_its_owner() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("commitscape-share-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a folder");
    let path = dir.join("shares.json");
    std::fs::write(&path, b"[]").expect("an old list");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644))
        .expect("readable by all");
    write_private(&path, b"[1]").expect("written");
    let mode = std::fs::metadata(&path)
        .expect("there")
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
    assert_eq!(std::fs::read(&path).expect("read"), b"[1]");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn base64url_both_ways() {
    for bytes in [&b""[..], b"f", b"fo", b"foo", b"foob", &[255, 254, 253, 0]] {
        assert_eq!(unbase64url(&base64url(bytes)).as_deref(), Some(bytes));
    }
    assert_eq!(base64url(&[251, 255]), "-_8");
}

#[test]
fn a_link_gives_its_site_id_and_key() {
    let link = format!("https://example.com/s/abc_DEF-1#{}", base64url(&KEY));
    let (origin, id, key) = parse_link(&link).expect("a link");
    assert_eq!(
        (origin.as_str(), id.as_str(), key),
        ("https://example.com", "abc_DEF-1", KEY)
    );
    assert!(parse_link("https://example.com/s/abc").is_none());
    assert!(parse_link("https://example.com/s/a/b#xyz").is_none());
}

#[test]
fn the_explanation_says_what_github_is_asked_and_with_whose_token() {
    let remote = Remote::parse("https://github.com/acme/rocket").expect("a GitHub remote");
    let asked = asks_github(Some(&remote), true, false).expect("GitHub is asked");
    assert!(asked.contains("acme/rocket"), "{asked}");
    assert!(asked.contains("your GitHub token"), "{asked}");
    let text = explain("rocket", "https://example.com", 4, Some(&asked));
    assert!(text.contains("No email addresses"), "{text}");
    assert!(text.ends_with(&asked), "{text}");
    let no_token = asks_github(Some(&remote), false, false).expect("said");
    assert!(no_token.contains("not asked"), "{no_token}");
    let offline = asks_github(Some(&remote), true, true).expect("said");
    assert!(offline.contains("--offline"), "{offline}");
    let no_remote = asks_github(None, false, false).expect("said");
    assert!(
        no_remote.contains("PyPI about its dependencies"),
        "{no_remote}"
    );
    assert!(
        asked.contains("GitHub (with your GitHub token) about its dependencies"),
        "{asked}"
    );
    assert!(!explain("rocket", "https://example.com", 1, None).contains("GitHub is"));
}

#[test]
fn a_report_without_response_times_says_so() {
    assert_eq!(without_responses(&GitHubAsked::Read), None);
    let not_asked =
        without_responses(&GitHubAsked::NotAsked("--offline was given".into())).expect("said");
    assert!(not_asked.contains("without response times"), "{not_asked}");
    assert!(not_asked.contains("--offline"), "{not_asked}");
    let failed =
        without_responses(&GitHubAsked::Failed("GitHub answered 502".into())).expect("said");
    assert!(failed.contains("did not answer"), "{failed}");
    assert_eq!(not_asked.lines().count(), 1);
}
