use commitscape_core::FileId;
use rayon::prelude::*;
use serde::Serialize;

use crate::analysis::Analysis;
use crate::facts::{each_once, Tally, Track, NONE};
use crate::people::{count, Owner};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MapNode {
    pub name: String,
    pub path: String,
    pub parent: Option<usize>,
    pub children: Vec<usize>,
    pub file: Option<FileId>,
    pub lines: u64,
    pub files: u32,
    pub complexity: u64,
    pub churn: u32,
    pub last_touched: i64,
    pub owner: Option<Owner>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CodeMap {
    pub nodes: Vec<MapNode>,
}

impl Analysis<'_> {
    /// HEAD's folders and ranked files as a tree, with what the Window did to each.
    pub fn code_map(&self) -> CodeMap {
        let index = self.index();
        let tree = self.tree();
        let every: Vec<u32> = (0..tree.len() as u32).collect();
        let used = self.used_in(&every);
        let nodes = (0u32..)
            .zip(used)
            .map(|(node, (churn, owner))| {
                let at = node as usize;
                let read = |all: &[u64]| all.get(at).copied().unwrap_or(0);
                MapNode {
                    name: lossy(tree.name(index, node)),
                    path: lossy(tree.path(index, node)),
                    parent: tree.parent_of(node).map(|p| p as usize),
                    children: tree
                        .largest(index, node, usize::MAX)
                        .into_iter()
                        .map(|c| c as usize)
                        .collect(),
                    file: tree
                        .file
                        .get(at)
                        .copied()
                        .filter(|&f| f != NONE)
                        .map(FileId),
                    lines: read(&tree.lines),
                    files: tree.files.get(at).copied().unwrap_or(0),
                    complexity: read(&tree.complexity),
                    churn,
                    last_touched: tree.touched.get(at).copied().unwrap_or(0),
                    owner,
                }
            })
            .collect();
        CodeMap { nodes }
    }

    /// Of each of some nodes of the Tree, how many counted commits by people touched it in the Window, and who made the most of them; of a node only Bulk Commits touched, who made the most of those.
    pub fn used_in(&self, nodes: &[u32]) -> Vec<(u32, Option<Owner>)> {
        let tree = self.tree();
        let (by_file, by_node, span) = (self.by_file(), self.by_node(), self.span());
        nodes
            .par_iter()
            .with_min_len(64)
            .map_init(
                || Tally::new(self.index().authors.len()),
                |tally, &node| {
                    let positions = match tree.file.get(node as usize) {
                        Some(&f) if f != NONE => by_file.within(f as usize, span),
                        _ => by_node.within(node as usize, span),
                    };
                    self.used(positions, tally)
                },
            )
            .collect()
    }

    fn used(&self, positions: &[u32], tally: &mut Tally) -> (u32, Option<Owner>) {
        let track = self.track();
        tally.clear();
        count(track, positions, tally);
        let churn = tally.total();
        if churn == 0 {
            for p in each_once(positions) {
                let who = track.who.get(p as usize);
                if let Some(person) = who.and_then(|&w| Track::person(w)) {
                    tally.add(person);
                }
            }
        }
        (churn, tally.most())
    }
}

fn lossy(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}
