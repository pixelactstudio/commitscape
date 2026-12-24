use std::ops::Range;

use crate::quick::QuickMap;

/// Numbers given to folders by their paths as they are first met: a folder's comes after that of the one around it, and the root, whose path is empty, is 0.
#[derive(Debug, Default)]
pub struct Folders<'p> {
    met: QuickMap<&'p [u8], u32>,
    last: (&'p [u8], u32),
}

/// The folder part of a path, with its last slash; empty for a file at the root.
pub fn folder_part(path: &[u8]) -> &[u8] {
    let end = path.iter().rposition(|&b| b == b'/').map_or(0, |i| i + 1);
    path.get(..end).unwrap_or_default()
}

impl<'p> Folders<'p> {
    /// The number of a folder, given by its path with the last slash. `new` numbers one not met yet, told the number of the folder around it and where its own name, with its slash, is in the path.
    pub fn number(
        &mut self,
        folder: &'p [u8],
        mut new: impl FnMut(u32, Range<usize>) -> u32,
    ) -> u32 {
        if folder == self.last.0 {
            return self.last.1;
        }
        let found = match self.met.get(folder) {
            Some(&number) => number,
            None => {
                let (mut around, mut from) = (0, 0);
                for (i, _) in folder.iter().enumerate().filter(|(_, &b)| b == b'/') {
                    let part = folder.get(..=i).unwrap_or_default();
                    around = *self
                        .met
                        .entry(part)
                        .or_insert_with(|| new(around, from..i + 1));
                    from = i + 1;
                }
                around
            }
        };
        self.last = (folder, found);
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_numbered_once_and_after_the_one_around_it() {
        let mut folders = Folders::default();
        let mut made: Vec<(u32, String)> = Vec::new();
        let paths: [&[u8]; 6] = [
            b"a/b/x.rs",
            b"a/b/y.rs",
            b"z.rs",
            b"a/z.rs",
            b"a/b/c/d/e.rs",
            b"/odd//x",
        ];
        let mut found = Vec::new();
        for path in paths {
            let folder = folder_part(path);
            found.push(folders.number(folder, |around, name| {
                let name = folder.get(name).unwrap_or_default();
                made.push((around, String::from_utf8_lossy(name).into_owned()));
                made.len() as u32
            }));
        }
        assert_eq!(found, [2, 2, 0, 1, 4, 7]);
        let made: Vec<(u32, &str)> = made.iter().map(|(p, n)| (*p, n.as_str())).collect();
        assert_eq!(
            made,
            [
                (0, "a/"),
                (1, "b/"),
                (2, "c/"),
                (3, "d/"),
                (0, "/"),
                (5, "odd/"),
                (6, "/")
            ]
        );
    }
}
