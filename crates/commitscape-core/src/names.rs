/// A few names to find in any case: whether one has the first letter and the length of a name asked for is known before any is compared.
#[derive(Debug)]
pub struct Names {
    lengths: [u32; 256],
    names: Vec<&'static str>,
}

impl Names {
    /// Some names, each shorter than 32 bytes.
    pub fn of(names: impl IntoIterator<Item = &'static str>) -> Names {
        let mut out = Names {
            lengths: [0; 256],
            names: names.into_iter().collect(),
        };
        for name in &out.names {
            let first = name.bytes().next().unwrap_or(0);
            for letter in [first.to_ascii_lowercase(), first.to_ascii_uppercase()] {
                if let Some(lengths) = out.lengths.get_mut(usize::from(letter)) {
                    *lengths |= 1 << name.len();
                }
            }
        }
        out
    }

    pub fn has(&self, name: &[u8]) -> bool {
        let first = name.first().copied().unwrap_or(0);
        let lengths = self.lengths.get(usize::from(first)).copied().unwrap_or(0);
        let length = u32::try_from(name.len()).ok();
        length
            .and_then(|n| lengths.checked_shr(n))
            .is_some_and(|l| l & 1 != 0)
            && self
                .names
                .iter()
                .any(|n| n.as_bytes().eq_ignore_ascii_case(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_found_in_any_case_and_nothing_else_is() {
        let all = [
            "go.mod",
            ".next",
            "docs",
            "doc",
            "_x",
            "a-name-of-thirty-one-letters-xx",
        ];
        let names = Names::of(all);
        for name in all {
            assert!(names.has(name.as_bytes()), "{name}");
            assert!(names.has(name.to_uppercase().as_bytes()), "{name}");
            assert!(!names.has(format!("{name}x").as_bytes()), "{name}");
            assert!(
                !names.has(name.get(1..).unwrap_or_default().as_bytes()),
                "{name}"
            );
        }
        for name in [
            "",
            "do",
            "dent",
            "go.sum",
            "\u{e9}",
            "a-name-of-thirty-two-letters-xxx",
        ] {
            assert!(!names.has(name.as_bytes()), "{name}");
        }
        assert!(!Names::of([]).has(b""));
    }
}
