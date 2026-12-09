use commitscape_core::{FileHistory, Index};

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

    /// When each file was first and last changed by a Mainline commit, by file; None when every commit counts, so the Index's own history holds.
    pub fn file_history(&self, index: &Index) -> Option<Vec<Option<FileHistory>>> {
        if !self.known
            || index
                .commits
                .iter()
                .enumerate()
                .all(|(at, _)| self.holds(at))
        {
            return None;
        }
        let mut out: Vec<Option<FileHistory>> = vec![None; index.paths.len()];
        for (at, c) in index.commits.iter().enumerate() {
            if !self.holds(at) {
                continue;
            }
            for change in index.changes_of(c) {
                if let Some(slot) = out.get_mut(change.file.idx()) {
                    *slot = Some(match *slot {
                        Some(h) => h.touched(c.time),
                        None => FileHistory {
                            first_seen: c.time,
                            last_touched: c.time,
                        },
                    });
                }
            }
        }
        Some(out)
    }
}
