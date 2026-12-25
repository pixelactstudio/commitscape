pub const ON_MAINLINE: u8 = 8;

/// Which commits of an Index a Report counts: those its default branch reaches (the Mainline), or every one when no Mainline is known.
#[derive(Debug, Clone, Copy, Default)]
pub struct Mainline<'i> {
    bits: &'i [u8],
    known: bool,
}

impl<'i> Mainline<'i> {
    /// The Mainline from each commit's Mainline bits, aligned with `index.commits`: unknown when no commit is on it.
    pub fn of(bits: &'i [u8]) -> Mainline<'i> {
        Mainline {
            bits,
            known: bits.iter().any(|b| b & ON_MAINLINE != 0),
        }
    }

    pub fn known(&self) -> bool {
        self.known
    }

    /// Each commit's Mainline bits, as `of` was given them.
    pub fn bits(&self) -> &'i [u8] {
        self.bits
    }

    /// Whether the commit at `at` in `index.commits` counts.
    pub fn holds(&self, at: usize) -> bool {
        !self.known || self.bits.get(at).is_some_and(|b| b & ON_MAINLINE != 0)
    }
}
