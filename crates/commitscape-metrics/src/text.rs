use std::cmp::Ordering;

/// Orders two paths as JavaScript orders the text they read as: by UTF-16 code unit, so a Report, the engine and the browser list files alike.
pub fn compare_text(a: &[u8], b: &[u8]) -> Ordering {
    if a.is_ascii() || b.is_ascii() {
        return a.cmp(b);
    }
    String::from_utf8_lossy(a)
        .encode_utf16()
        .cmp(String::from_utf8_lossy(b).encode_utf16())
}

/// The first letters of a text as a number: the text with the lower one comes first, in the order of `compare_text` and in that of the bytes, and of two with the same number either may. From the first letter that is not ASCII on, every letter counts the same.
pub fn first_letters(text: &[u8]) -> u128 {
    let mut out = [0; 16];
    for (slot, b) in out.iter_mut().zip(text) {
        *slot = *b;
    }
    let letters = u128::from_be_bytes(out);
    let others = letters & u128::from_be_bytes([0x80; 16]);
    letters | u128::MAX.checked_shr(others.leading_zeros()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_letters_of_a_text_order_it_as_the_whole_of_it_does() {
        let starts = [
            "",
            "a",
            "ab",
            "a/",
            "abcdefghijklmno",
            "abcdefghijklmnop",
            "\u{e9}",
        ];
        let ends = [
            "",
            "\0",
            "/",
            "b",
            "\u{e9}",
            "\u{ff61}",
            "\u{1d49c}",
            "z\u{e9}a",
        ];
        let texts = starts
            .iter()
            .flat_map(|a| ends.iter().map(move |b| format!("{a}{b}")));
        let mut texts: Vec<Vec<u8>> = texts.map(String::into_bytes).collect();
        texts.extend([b"a\xff".to_vec(), b"a\xffb".to_vec(), b"\xfe/".to_vec()]);
        let mut told = 0;
        for a in &texts {
            for b in &texts {
                let found = first_letters(a).cmp(&first_letters(b));
                told += usize::from(found.is_ne());
                assert_eq!(
                    found.then(compare_text(a, b)),
                    compare_text(a, b),
                    "{a:?} {b:?}"
                );
                assert_eq!(found.then(a.cmp(b)), a.cmp(b), "{a:?} {b:?}");
            }
        }
        assert!(told > texts.len() * texts.len() / 2);
    }

    #[test]
    fn text_is_ordered_by_utf16_code_unit() {
        assert_eq!(compare_text(b"a", b"b"), Ordering::Less);
        assert_eq!(compare_text(b"a/", b"a"), Ordering::Greater);
        assert_eq!(compare_text(b"z", "\u{e9}".as_bytes()), Ordering::Less);
        let (halfwidth, script) = ("\u{ff61}".as_bytes(), "\u{1d49c}".as_bytes());
        assert_eq!(halfwidth.cmp(script), Ordering::Less);
        assert_eq!(compare_text(halfwidth, script), Ordering::Greater);
    }
}
