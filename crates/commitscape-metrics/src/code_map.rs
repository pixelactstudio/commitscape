use std::collections::HashMap;

use commitscape_core::{AuthorId, FileId};
use serde::Serialize;

use crate::analysis::{counts, Analysis};
use crate::people::Owner;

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
    pub fn code_map(&self) -> CodeMap {
        let index = self.index();
        let mut nodes = vec![node(String::new(), String::new(), None, None)];
        let mut dirs: HashMap<Vec<u8>, usize> = HashMap::new();
        let mut leaf_of: Vec<Option<usize>> = vec![None; index.paths.len()];

        for h in self.ranked() {
            let Some(path) = index.paths.path(h.file) else {
                continue;
            };
            let mut parent = 0;
            let mut start = 0;
            for (i, &b) in path.iter().enumerate() {
                if b != b'/' {
                    continue;
                }
                let dir = path.get(..=i).unwrap_or_default();
                parent = match dirs.get(dir) {
                    Some(&n) => n,
                    None => {
                        let name = lossy(path.get(start..i).unwrap_or_default());
                        let n = add(&mut nodes, node(name, lossy(dir), Some(parent), None));
                        dirs.insert(dir.to_vec(), n);
                        n
                    }
                };
                start = i + 1;
            }
            let mut leaf = node(
                lossy(path.get(start..).unwrap_or_default()),
                lossy(path),
                Some(parent),
                Some(h.file),
            );
            leaf.lines = u64::from(h.loc);
            leaf.files = 1;
            if h.class.is_code() {
                leaf.complexity = u64::from(h.indent_levels);
            }
            leaf.last_touched = self.history_of(h.file).map_or(0, |f| f.last_touched);
            let n = add(&mut nodes, leaf);
            if let Some(slot) = leaf_of.get_mut(h.file.idx()) {
                *slot = Some(n);
            }
        }

        for i in (1..nodes.len()).rev() {
            let Some(child) = nodes.get(i) else {
                continue;
            };
            let (lines, files, complexity, last, parent) = (
                child.lines,
                child.files,
                child.complexity,
                child.last_touched,
                child.parent,
            );
            if let Some(p) = parent.and_then(|p| nodes.get_mut(p)) {
                p.lines += lines;
                p.files += files;
                p.complexity += complexity;
                p.last_touched = p.last_touched.max(last);
            }
        }

        let options = self.options();
        let mut counted_for = vec![0u32; nodes.len()];
        let mut made: HashMap<(usize, AuthorId), u32> = HashMap::new();
        let mut bulk: HashMap<(usize, AuthorId), u32> = HashMap::new();
        for (n, commit) in self.window_commits().enumerate() {
            if commit.is_merge() {
                continue;
            }
            let counted = counts(commit, &options);
            let Some(author) = self.person_of(commit) else {
                continue;
            };
            let stamp = n as u32 + 1;
            for change in index.changes_of(commit) {
                let mut at = leaf_of.get(change.file.idx()).copied().flatten();
                while let Some(i) = at {
                    if counted_for.get(i) == Some(&stamp) {
                        break;
                    }
                    if let Some(s) = counted_for.get_mut(i) {
                        *s = stamp;
                    }
                    let Some(node) = nodes.get_mut(i) else {
                        break;
                    };
                    if counted {
                        node.churn += 1;
                        *made.entry((i, author)).or_default() += 1;
                    } else {
                        *bulk.entry((i, author)).or_default() += 1;
                    }
                    at = node.parent;
                }
            }
        }

        let best = most_of(&made, nodes.len());
        drop(made);
        let best_bulk = most_of(&bulk, nodes.len());
        for (node, owner) in nodes.iter_mut().zip(best.into_iter().zip(best_bulk)) {
            node.owner = owner.0.or(owner.1);
        }

        let sizes: Vec<(u64, String)> = nodes.iter().map(|n| (n.lines, n.name.clone())).collect();
        for node in &mut nodes {
            node.children.sort_by(|&a, &b| {
                let (a, b) = (sizes.get(a), sizes.get(b));
                b.map(|s| s.0)
                    .cmp(&a.map(|s| s.0))
                    .then_with(|| match (a, b) {
                        (Some(a), Some(b)) => {
                            crate::text::compare_text(a.1.as_bytes(), b.1.as_bytes())
                        }
                        (a, b) => a.map(|s| &s.1).cmp(&b.map(|s| &s.1)),
                    })
            });
        }
        CodeMap { nodes }
    }
}

fn most_of(made: &HashMap<(usize, AuthorId), u32>, nodes: usize) -> Vec<Option<Owner>> {
    let mut best: Vec<Option<Owner>> = vec![None; nodes];
    for (&(at, author), &commits) in made {
        if let Some(slot) = best.get_mut(at) {
            let better = slot
                .is_none_or(|b| commits > b.commits || (commits == b.commits && author < b.author));
            if better {
                *slot = Some(Owner { author, commits });
            }
        }
    }
    best
}

fn node(name: String, path: String, parent: Option<usize>, file: Option<FileId>) -> MapNode {
    MapNode {
        name,
        path,
        parent,
        children: Vec::new(),
        file,
        lines: 0,
        files: 0,
        complexity: 0,
        churn: 0,
        last_touched: 0,
        owner: None,
    }
}

fn add(nodes: &mut Vec<MapNode>, new: MapNode) -> usize {
    let n = nodes.len();
    if let Some(p) = new.parent.and_then(|p| nodes.get_mut(p)) {
        p.children.push(n);
    }
    nodes.push(new);
    n
}

fn lossy(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}
