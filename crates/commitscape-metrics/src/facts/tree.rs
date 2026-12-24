use std::ops::Range;

use commitscape_core::{FileId, Index};

use super::NONE;
use crate::quick::QuickMap;
use crate::spread::{spans, spread};
use crate::text::compare_text;

#[derive(Debug, Clone, Copy)]
struct Named {
    file: u32,
    from: u32,
    to: u32,
}

/// The folders and the files of HEAD that metrics rank, as numbered nodes: node 0 is the root, a folder comes before what is in it, and nodes are numbered in the order HEAD's files first need them. `file` is a file node's FileId (`NONE` for a folder), `leaf` the node of a FileId, and `lines`, `files`, `complexity` and `touched` cover everything in a node.
#[derive(Debug, Default)]
pub struct Tree {
    pub parent: Vec<u32>,
    pub file: Vec<u32>,
    pub leaf: Vec<u32>,
    pub lines: Vec<u64>,
    pub files: Vec<u32>,
    pub complexity: Vec<u64>,
    pub touched: Vec<i64>,
    named: Vec<Named>,
    starts: Vec<u32>,
    children: Vec<u32>,
}

impl Tree {
    pub(super) fn read(index: &Index, touched: impl Fn(FileId) -> i64) -> Tree {
        let mut out = Tree {
            leaf: vec![NONE; index.paths.len()],
            ..Tree::default()
        };
        out.push(
            NONE,
            NONE,
            Named {
                file: NONE,
                from: 0,
                to: 0,
            },
        );
        let mut folders: QuickMap<&[u8], u32> = QuickMap::default();
        let mut last: (&[u8], u32) = (&[], 0);
        for h in index.head.iter().filter(|h| h.class.is_rankable()) {
            let Some(path) = index.paths.path(h.file) else {
                continue;
            };
            let cut = path.iter().rposition(|&b| b == b'/').map_or(0, |i| i + 1);
            let folder = path.get(..cut).unwrap_or_default();
            if folder != last.0 {
                let node = match folders.get(folder) {
                    Some(&node) => node,
                    None => out.folders_of(&mut folders, h.file, path, cut),
                };
                last = (folder, node);
            }
            let node = out.push(
                last.1,
                h.file.0,
                Named {
                    file: h.file.0,
                    from: cut as u32,
                    to: path.len() as u32,
                },
            );
            let at = node as usize;
            if let Some(n) = out.lines.get_mut(at) {
                *n = u64::from(h.loc);
            }
            if let Some(n) = out.files.get_mut(at) {
                *n = 1;
            }
            if h.class.is_code() {
                if let Some(n) = out.complexity.get_mut(at) {
                    *n = u64::from(h.indent_levels);
                }
            }
            if let Some(t) = out.touched.get_mut(at) {
                *t = touched(h.file);
            }
            if let Some(slot) = out.leaf.get_mut(h.file.idx()) {
                *slot = node;
            }
        }
        out.total();
        out.family(index);
        out
    }

    fn push(&mut self, parent: u32, file: u32, named: Named) -> u32 {
        let node = self.parent.len() as u32;
        self.parent.push(parent);
        self.file.push(file);
        self.named.push(named);
        self.lines.push(0);
        self.files.push(0);
        self.complexity.push(0);
        self.touched.push(0);
        node
    }

    fn folders_of<'p>(
        &mut self,
        folders: &mut QuickMap<&'p [u8], u32>,
        file: FileId,
        path: &'p [u8],
        cut: usize,
    ) -> u32 {
        let mut parent = 0;
        let mut from = 0;
        for (i, _) in path
            .iter()
            .enumerate()
            .take(cut)
            .filter(|(_, &b)| b == b'/')
        {
            let folder = path.get(..=i).unwrap_or_default();
            parent = match folders.get(folder) {
                Some(&node) => node,
                None => {
                    let named = Named {
                        file: file.0,
                        from,
                        to: i as u32 + 1,
                    };
                    let node = self.push(parent, NONE, named);
                    folders.insert(folder, node);
                    node
                }
            };
            from = i as u32 + 1;
        }
        parent
    }

    fn total(&mut self) {
        for node in (1..self.parent.len()).rev() {
            let parent = self.parent.get(node).map_or(0, |&p| p as usize);
            add(&mut self.lines, node, parent);
            add(&mut self.files, node, parent);
            add(&mut self.complexity, node, parent);
            let touched = self.touched.get(node).copied().unwrap_or(0);
            if let Some(t) = self.touched.get_mut(parent) {
                *t = (*t).max(touched);
            }
        }
    }

    fn family(&mut self, index: &Index) {
        let nodes = self.parent.len();
        let mut starts = vec![0u32; nodes + 1];
        for &p in self.parent.iter().skip(1) {
            if let Some(n) = starts.get_mut(p as usize + 1) {
                *n += 1;
            }
        }
        let mut sum = 0;
        for s in &mut starts {
            sum += *s;
            *s = sum;
        }
        let mut next = starts.clone();
        let mut children = vec![0u32; sum as usize];
        for (node, &p) in (0u32..).zip(&self.parent).skip(1) {
            if let Some(slot) = next.get_mut(p as usize) {
                if let Some(child) = children.get_mut(*slot as usize) {
                    *child = node;
                }
                *slot += 1;
            }
        }
        self.starts = starts;
        let lines = |node: u32| self.lines.get(node as usize).copied().unwrap_or(0);
        self.sorted(&mut children, |a, b| {
            lines(b)
                .cmp(&lines(a))
                .then_with(|| compare_text(self.name(index, a), self.name(index, b)))
                .then(a.cmp(&b))
        });
        self.children = children;
    }

    fn sorted(&self, children: &mut [u32], order: impl Fn(u32, u32) -> std::cmp::Ordering + Sync) {
        let mut groups: Vec<(Range<usize>, &mut [u32])> = Vec::new();
        let mut rest = children;
        for nodes in spans(self.parent.len(), 8_000) {
            let len = self.held(nodes.end) - self.held(nodes.start);
            let (own, other) = rest.split_at_mut(len);
            groups.push((nodes, own));
            rest = other;
        }
        spread(groups, |(nodes, mut own)| {
            for node in nodes {
                let (here, after) = own.split_at_mut(self.held(node + 1) - self.held(node));
                here.sort_unstable_by(|&a, &b| order(a, b));
                own = after;
            }
        });
    }

    fn held(&self, node: usize) -> usize {
        self.starts.get(node).copied().unwrap_or(0) as usize
    }

    /// How many nodes there are.
    pub fn len(&self) -> usize {
        self.parent.len()
    }

    pub fn is_empty(&self) -> bool {
        self.parent.is_empty()
    }

    pub fn is_folder(&self, node: u32) -> bool {
        self.file.get(node as usize) == Some(&NONE)
    }

    /// What is in a folder, the most lines first.
    pub fn children(&self, node: u32) -> &[u32] {
        let node = node as usize;
        self.children
            .get(self.held(node)..self.held(node + 1))
            .unwrap_or_default()
    }

    pub fn parent_of(&self, node: u32) -> Option<u32> {
        self.parent
            .get(node as usize)
            .copied()
            .filter(|&p| p != NONE)
    }

    /// The folder a ranked file at HEAD is in.
    pub fn folder_of(&self, file: FileId) -> Option<u32> {
        let leaf = self.leaf.get(file.idx()).copied()?;
        self.parent_of(leaf)
    }

    /// A node and every folder around it, the root last.
    pub fn up(&self, node: u32) -> impl Iterator<Item = u32> + '_ {
        std::iter::successors(Some(node), move |&n| self.parent_of(n))
    }

    /// The path of a node: a file's, or a folder's with its last slash; empty for the root.
    pub fn path<'i>(&self, index: &'i Index, node: u32) -> &'i [u8] {
        self.text(index, node, |n| 0..n.to as usize)
    }

    /// The last part of a node's path, without the slash of a folder.
    pub fn name<'i>(&self, index: &'i Index, node: u32) -> &'i [u8] {
        let folder = usize::from(self.is_folder(node));
        self.text(index, node, |n| {
            n.from as usize..(n.to as usize).saturating_sub(folder)
        })
    }

    fn text<'i>(
        &self,
        index: &'i Index,
        node: u32,
        part: impl Fn(&Named) -> Range<usize>,
    ) -> &'i [u8] {
        self.named
            .get(node as usize)
            .and_then(|n| index.paths.path(FileId(n.file))?.get(part(n)))
            .unwrap_or_default()
    }

    /// The node at a path as text, a folder's with its last slash; the root for an empty one.
    pub fn find(&self, index: &Index, path: &str) -> Option<u32> {
        let mut node = 0u32;
        let mut rest = path.as_bytes();
        while !rest.is_empty() {
            let slash = rest.iter().position(|&b| b == b'/');
            let name = rest.get(..slash.unwrap_or(rest.len())).unwrap_or_default();
            let next = self
                .children(node)
                .iter()
                .copied()
                .find(|&c| self.is_folder(c) == slash.is_some() && self.name(index, c) == name);
            let Some(next) = next else {
                return self.find_as_text(index, path);
            };
            node = next;
            rest = match slash {
                Some(i) => rest.get(i + 1..).unwrap_or_default(),
                None => &[],
            };
        }
        Some(node)
    }

    fn find_as_text(&self, index: &Index, path: &str) -> Option<u32> {
        if !path.contains(char::REPLACEMENT_CHARACTER) {
            return None;
        }
        (0..self.len() as u32).find(|&n| String::from_utf8_lossy(self.path(index, n)) == path)
    }

    pub(super) fn in_order(&self, index: &Index) -> Vec<u32> {
        let plain = self
            .file
            .iter()
            .filter(|&&f| f != NONE)
            .filter_map(|&f| index.paths.path(FileId(f)))
            .all(|p| std::str::from_utf8(p).is_ok());
        if !plain {
            let mut files: Vec<u32> = self.file.iter().copied().filter(|&f| f != NONE).collect();
            files.sort_by(|&a, &b| {
                let text = |f| index.paths.path(FileId(f)).unwrap_or_default();
                compare_text(text(a), text(b)).then(a.cmp(&b))
            });
            return files;
        }
        let entries: Vec<&[u8]> = (0..self.len() as u32)
            .map(|n| self.text(index, n, |n| n.from as usize..n.to as usize))
            .collect();
        let entry = |n: u32| entries.get(n as usize).copied().unwrap_or_default();
        let mut children = self.children.clone();
        self.sorted(&mut children, |a, b| {
            compare_text(entry(a), entry(b)).then(a.cmp(&b))
        });
        let mut out = Vec::with_capacity(self.len());
        let mut open: Vec<Range<usize>> = std::iter::once(self.held(0)..self.held(1)).collect();
        while let Some(folder) = open.last_mut() {
            let Some(at) = folder.next() else {
                open.pop();
                continue;
            };
            let Some(&node) = children.get(at) else {
                continue;
            };
            match self.file.get(node as usize) {
                Some(&file) if file != NONE => out.push(file),
                _ => open.push(self.held(node as usize)..self.held(node as usize + 1)),
            }
        }
        out
    }

    pub fn heap_bytes(&self) -> usize {
        let numbers = self.parent.capacity()
            + self.file.capacity()
            + self.leaf.capacity()
            + self.files.capacity()
            + self.starts.capacity()
            + self.children.capacity();
        let wide = self.lines.capacity() + self.complexity.capacity() + self.touched.capacity();
        numbers * size_of::<u32>()
            + wide * size_of::<u64>()
            + self.named.capacity() * size_of::<Named>()
    }
}

fn add<T: Copy + std::ops::AddAssign>(all: &mut [T], node: usize, parent: usize) {
    let Some(&own) = all.get(node) else {
        return;
    };
    if let Some(n) = all.get_mut(parent) {
        *n += own;
    }
}
