use std::cmp::Reverse;
use std::ops::Range;

use commitscape_core::{FileId, Index};

use super::folders::{Folders, Named, Renumbered};
use super::postings::Postings;
use super::NONE;
use crate::analysis::top_of;
use crate::text::{compare_text, first_letters};

/// The folders and the files of HEAD that metrics rank, as numbered nodes: node 0 is the root, a folder comes before what is in it, and nodes are numbered in the order HEAD's files first need them. `file` is a file node's FileId and `folder` a folder node's number in the Folders (`NONE` for the other kind), `leaf` the node of a FileId, and `lines`, `files`, `complexity` and `touched` cover everything in a node.
#[derive(Debug, Default)]
pub struct Tree {
    pub parent: Vec<u32>,
    pub file: Vec<u32>,
    pub folder: Vec<u32>,
    pub leaf: Vec<u32>,
    pub lines: Vec<u64>,
    pub files: Vec<u32>,
    pub complexity: Vec<u64>,
    pub touched: Vec<i64>,
    named: Vec<Named>,
    inside: Postings,
}

/// The commits in each folder of a Tree, which are kept by the folder's number in the Folders.
#[derive(Clone, Copy)]
pub struct ByNode<'f> {
    pub(super) tree: &'f Tree,
    pub(super) by_folder: &'f Postings,
}

impl<'f> ByNode<'f> {
    /// The commits in a folder between two positions; none for the node of a file.
    pub fn within(&self, node: u32, span: &Range<usize>) -> &'f [u32] {
        let folder = self.tree.folder.get(node as usize);
        folder.map_or(&[], |&d| self.by_folder.within(d as usize, span))
    }
}

struct Node {
    parent: u32,
    file: u32,
    folder: u32,
    named: Named,
    lines: u64,
    complexity: u64,
    touched: i64,
}

impl Node {
    fn folder(parent: u32, folder: u32, named: Named) -> Node {
        Node {
            parent,
            file: NONE,
            folder,
            named,
            lines: 0,
            complexity: 0,
            touched: 0,
        }
    }
}

impl Tree {
    pub(super) fn read(index: &Index, folders: &Folders, touched: impl Fn(FileId) -> i64) -> Tree {
        let room = index.head.len() + folders.len();
        let mut out = Tree {
            parent: Vec::with_capacity(room),
            file: Vec::with_capacity(room),
            folder: Vec::with_capacity(room),
            leaf: vec![NONE; index.paths.len()],
            lines: Vec::with_capacity(room),
            files: Vec::with_capacity(room),
            complexity: Vec::with_capacity(room),
            touched: Vec::with_capacity(room),
            named: Vec::with_capacity(room),
            inside: Postings::default(),
        };
        out.push(Node::folder(NONE, 0, Named::ROOT));
        let mut numbered = Renumbered::of(folders);
        for h in index.head.iter().filter(|h| h.class.is_rankable()) {
            let Some(path) = index.paths.path(h.file) else {
                continue;
            };
            let folder = folders.of(h.file);
            let parent = numbered.number(folders, folder, |d, around| {
                out.push(Node::folder(around, d, folders.named(d)))
            });
            let node = out.push(Node {
                parent,
                file: h.file.0,
                folder: NONE,
                named: Named {
                    file: h.file.0,
                    from: folders.named(folder).to,
                    to: path.len() as u32,
                },
                lines: u64::from(h.loc),
                complexity: if h.class.is_code() {
                    u64::from(h.indent_levels)
                } else {
                    0
                },
                touched: touched(h.file),
            });
            if let Some(slot) = out.leaf.get_mut(h.file.idx()) {
                *slot = node;
            }
        }
        out.total();
        out.fit();
        let around = out.parent.iter().map(|&p| (p != NONE).then_some(p));
        out.inside = Postings::by_key(out.parent.len(), around);
        out
    }

    fn fit(&mut self) {
        self.parent.shrink_to_fit();
        self.file.shrink_to_fit();
        self.folder.shrink_to_fit();
        self.lines.shrink_to_fit();
        self.files.shrink_to_fit();
        self.complexity.shrink_to_fit();
        self.touched.shrink_to_fit();
        self.named.shrink_to_fit();
    }

    fn push(&mut self, node: Node) -> u32 {
        let number = self.parent.len() as u32;
        self.parent.push(node.parent);
        self.file.push(node.file);
        self.folder.push(node.folder);
        self.named.push(node.named);
        self.lines.push(node.lines);
        self.files.push(u32::from(node.file != NONE));
        self.complexity.push(node.complexity);
        self.touched.push(node.touched);
        number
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

    /// The nodes that are folders, in the order of their numbers.
    pub fn folders(&self) -> Vec<u32> {
        let nodes = 0..self.len() as u32;
        nodes.filter(|&n| self.is_folder(n)).collect()
    }

    /// What is right inside a folder, in the order of their numbers.
    pub fn inside(&self, node: u32) -> &[u32] {
        self.inside.of(node as usize)
    }

    /// What is right inside a folder, the most lines first: at most `most` of it.
    pub fn largest(&self, index: &Index, node: u32, most: usize) -> Vec<u32> {
        let lines = |n: u32| self.lines.get(n as usize).copied().unwrap_or(0);
        let said = |n: u32| (Reverse(lines(n)), first_letters(self.name(index, n)));
        let mut out: Vec<_> = self.inside(node).iter().map(|&n| (said(n), n)).collect();
        top_of(&mut out, most, |(x, a), (y, b)| {
            let by_name = || compare_text(self.name(index, *a), self.name(index, *b));
            x.cmp(y).then_with(by_name).then(a.cmp(b))
        });
        out.into_iter().map(|(_, n)| n).collect()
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
        let named = self.named.get(node as usize);
        named.map_or(&[], |n| n.path(index))
    }

    /// The last part of a node's path, without the slash of a folder.
    pub fn name<'i>(&self, index: &'i Index, node: u32) -> &'i [u8] {
        let named = self.named.get(node as usize);
        let name = named.map_or(&[][..], |n| n.name(index));
        if self.is_folder(node) {
            name.strip_suffix(b"/").unwrap_or(name)
        } else {
            name
        }
    }

    /// The node at a path as text, a folder's with its last slash; the root for an empty one.
    pub fn find(&self, index: &Index, path: &str) -> Option<u32> {
        let mut node = 0u32;
        let mut rest = path.as_bytes();
        while !rest.is_empty() {
            let slash = rest.iter().position(|&b| b == b'/');
            let name = rest.get(..slash.unwrap_or(rest.len())).unwrap_or_default();
            let next = self
                .inside(node)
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

    pub fn heap_bytes(&self) -> usize {
        let numbers = self.parent.capacity()
            + self.file.capacity()
            + self.folder.capacity()
            + self.leaf.capacity()
            + self.files.capacity();
        let wide = self.lines.capacity() + self.complexity.capacity() + self.touched.capacity();
        numbers * size_of::<u32>()
            + wide * size_of::<u64>()
            + self.named.capacity() * size_of::<Named>()
            + self.inside.heap_bytes()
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
