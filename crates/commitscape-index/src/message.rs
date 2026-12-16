use commitscape_core::{CommitKind, SUBJECT_CAP};

pub fn subject_of(message: &[u8]) -> String {
    let first = message.split(|&b| b == b'\n').next().unwrap_or_default();
    let text = String::from_utf8_lossy(first);
    let text = text.trim();
    let mut end = text.len().min(SUBJECT_CAP);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.get(..end).unwrap_or_default().to_string()
}

/// The Commit Kind a commit message's subject says, or Other when it says none (the files may still say one).
pub fn kind_of(message: &[u8]) -> CommitKind {
    let text = String::from_utf8_lossy(message);
    commitscape_core::read_subject(text.lines().next().unwrap_or_default())
        .kind
        .unwrap_or(CommitKind::Other)
}

/// The name and address of each `Co-authored-by: Name <address>` trailer line in a commit message, in order, the same one once.
pub fn co_authors_of(message: &[u8]) -> Vec<(Vec<u8>, Vec<u8>)> {
    const KEY: &[u8] = b"co-authored-by:";
    let mut out: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
    for line in message.split(|&b| b == b'\n') {
        let line = line.trim_ascii();
        let Some(head) = line.get(..KEY.len()) else {
            continue;
        };
        if !head.eq_ignore_ascii_case(KEY) {
            continue;
        }
        let rest = line.get(KEY.len()..).unwrap_or_default();
        let (Some(open), Some(close)) = (
            rest.iter().position(|&b| b == b'<'),
            rest.iter().rposition(|&b| b == b'>'),
        ) else {
            continue;
        };
        let name = rest.get(..open).unwrap_or_default().trim_ascii();
        let email = rest.get(open + 1..close).unwrap_or_default().trim_ascii();
        if email.is_empty() || !email.contains(&b'@') {
            continue;
        }
        let found = (name.to_vec(), email.to_vec());
        if !out.contains(&found) {
            out.push(found);
        }
    }
    out
}

#[cfg(test)]
mod co_author_tests {
    use super::co_authors_of;

    #[test]
    fn co_authors_are_read_from_trailer_lines_in_any_case_once_each() {
        let message = b"feat: pair on it (#12)\n\nbody\n\nCo-authored-by: Ada Lovelace <ada@example.com>\nco-authored-by:Bob <bob@example.com>\r\nCo-Authored-By: Ada Lovelace <ada@example.com>\nCo-authored-by: no address\nCo-authored-by: Cy <not an address>\n";
        assert_eq!(
            co_authors_of(message),
            vec![
                (b"Ada Lovelace".to_vec(), b"ada@example.com".to_vec()),
                (b"Bob".to_vec(), b"bob@example.com".to_vec()),
            ]
        );
        assert!(co_authors_of(b"fix: alone\n\nSigned-off-by: Ada <ada@example.com>").is_empty());
    }
}

#[cfg(test)]
mod subject_tests {
    use super::subject_of;

    #[test]
    fn a_subject_is_the_first_line_trimmed_and_capped_at_a_character() {
        assert_eq!(subject_of(b"  fix: the walk  \n\nbody"), "fix: the walk");
        assert_eq!(subject_of(b""), "");
        let long = format!("{}\u{e9} and more", "a".repeat(199));
        assert_eq!(subject_of(long.as_bytes()), "a".repeat(199));
    }
}
