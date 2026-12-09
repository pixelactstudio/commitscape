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
