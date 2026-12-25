use std::ops::Range;

use commitscape_core::{FileId, Index};

use super::NONE;
use crate::quick::QuickMap;

/// Every folder a file of the history is or was in, numbered as the files, by FileId, first need them: 0 is the root, whose path is empty, and a folder comes after the one around it.
#[derive(Debug, Default)]
pub struct Folders {
    of: Vec<u32>,
    around: Vec<u32>,
    named: Vec<Named>,
}

/// Where the last part of a folder's or a file's path is, a folder's with its slash: from one byte to another in the path of a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Named {
    pub file: u32,
    pub from: u32,
    pub to: u32,
}

impl Named {
    pub const ROOT: Named = Named {
        file: NONE,
        from: 0,
        to: 0,
    };

    /// The whole path up to there.
    pub fn path<'i>(&self, index: &'i Index) -> &'i [u8] {
        self.text(index, 0..self.to)
    }

    /// The last part of it.
    pub fn name<'i>(&self, index: &'i Index) -> &'i [u8] {
        self.text(index, self.from..self.to)
    }

    fn text<'i>(&self, index: &'i Index, part: Range<u32>) -> &'i [u8] {
        let path = index.paths.path(FileId(self.file));
        path.and_then(|p| p.get(part.start as usize..part.end as usize))
            .unwrap_or_default()
    }
}

/// The folder part of a path, with its last slash; empty for a file at the root.
pub fn folder_part(path: &[u8]) -> &[u8] {
    let end = path.iter().rposition(|&b| b == b'/').map_or(0, |i| i + 1);
    path.get(..end).unwrap_or_default()
}

impl Folders {
    pub(super) fn read(index: &Index) -> Folders {
        let files = index.paths.len();
        let mut out = Folders {
            of: Vec::with_capacity(files),
            around: vec![NONE],
            named: vec![Named::ROOT],
        };
        let mut met: QuickMap<&[u8], u32> = QuickMap::default();
        let mut last: (&[u8], u32) = (&[], 0);
        for f in 0..files as u32 {
            let folder = folder_part(index.paths.path(FileId(f)).unwrap_or_default());
            if folder != last.0 {
                let known = met.get(folder).copied();
                let own = known.unwrap_or_else(|| out.number(&mut met, folder, f));
                last = (folder, own);
            }
            out.of.push(last.1);
        }
        out
    }

    fn number<'i>(
        &mut self,
        met: &mut QuickMap<&'i [u8], u32>,
        folder: &'i [u8],
        file: u32,
    ) -> u32 {
        let (mut around, mut from) = (0, 0);
        for (i, _) in folder.iter().enumerate().filter(|(_, &b)| b == b'/') {
            let part = folder.get(..=i).unwrap_or_default();
            let to = i as u32 + 1;
            around = *met.entry(part).or_insert_with(|| {
                self.around.push(around);
                self.named.push(Named { file, from, to });
                self.around.len() as u32 - 1
            });
            from = to;
        }
        around
    }

    /// How many folders there are, the root among them.
    pub fn len(&self) -> usize {
        self.around.len()
    }

    pub fn is_empty(&self) -> bool {
        self.around.is_empty()
    }

    /// The folder of a file; the root for one the Index does not know.
    pub fn of(&self, file: FileId) -> u32 {
        self.of.get(file.idx()).copied().unwrap_or(0)
    }

    /// The folder around one; None for the root.
    pub fn around(&self, folder: u32) -> Option<u32> {
        let around = self.around.get(folder as usize).copied();
        around.filter(|&a| a != NONE)
    }

    /// A folder and those around it, the root last.
    pub fn up(&self, folder: u32) -> impl Iterator<Item = u32> + '_ {
        std::iter::successors(Some(folder), move |&d| self.around(d))
    }

    /// Where a folder's path is.
    pub fn named(&self, folder: u32) -> Named {
        let named = self.named.get(folder as usize).copied();
        named.unwrap_or(Named::ROOT)
    }

    /// How many bytes of a file's path are its folder's, the last slash included.
    pub fn end(&self, folder: u32) -> usize {
        self.named(folder).to as usize
    }

    /// The path of a folder, with its last slash; empty for the root.
    pub fn path<'i>(&self, index: &'i Index, folder: u32) -> &'i [u8] {
        self.named(folder).path(index)
    }

    /// The last part of a folder's path, with its slash.
    pub fn name<'i>(&self, index: &'i Index, folder: u32) -> &'i [u8] {
        self.named(folder).name(index)
    }

    /// What each folder has from the one around it and its own name, which `own` is told without its slash.
    pub fn handed_down<T: Copy>(
        &self,
        index: &Index,
        root: T,
        own: impl Fn(T, &[u8]) -> T,
    ) -> Vec<T> {
        let mut out = Vec::with_capacity(self.len());
        out.push(root);
        for folder in 1..self.len() as u32 {
            let around = self.around(folder).and_then(|a| out.get(a as usize));
            let around = around.copied().unwrap_or(root);
            let name = self.name(index, folder);
            out.push(own(around, name.strip_suffix(b"/").unwrap_or(name)));
        }
        out
    }

    pub fn heap_bytes(&self) -> usize {
        (self.of.capacity() + self.around.capacity()) * size_of::<u32>()
            + self.named.capacity() * size_of::<Named>()
    }
}

/// Numbers of their own for some of the folders, given in the order they are asked for and to a folder after the one around it; the root's is 0.
pub struct Renumbered {
    number: Vec<u32>,
    waiting: Vec<u32>,
}

impl Renumbered {
    pub fn of(folders: &Folders) -> Renumbered {
        let mut number = vec![NONE; folders.len()];
        if let Some(root) = number.first_mut() {
            *root = 0;
        }
        Renumbered {
            number,
            waiting: Vec::new(),
        }
    }

    /// The number of a folder: `new` gives one to each folder that has none yet, told the folder and the number of the one around it.
    pub fn number(
        &mut self,
        folders: &Folders,
        folder: u32,
        mut new: impl FnMut(u32, u32) -> u32,
    ) -> u32 {
        let mut at = Some(folder);
        let mut own = 0;
        while let Some(d) = at {
            match self.number.get(d as usize) {
                Some(&n) if n != NONE => {
                    own = n;
                    break;
                }
                _ => self.waiting.push(d),
            }
            at = folders.around(d);
        }
        while let Some(d) = self.waiting.pop() {
            own = new(d, own);
            if let Some(slot) = self.number.get_mut(d as usize) {
                *slot = own;
            }
        }
        own
    }
}
