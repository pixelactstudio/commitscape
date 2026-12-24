use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};

use commitscape_core::{Index, Oid, ParentTable, NO_PARENT};
use commitscape_index::{Held, Lookup};

pub const ROUNDS: usize = 4;

pub type File = Option<(u16, Oid)>;

type One<'a> = dyn FnMut(&[Vec<u8>], &Lookup) -> Option<Vec<Held>> + 'a;

/// A path a commit changed, by its place in the sorted names, with its mode and blob before and after.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Changed {
    pub path: u32,
    pub before: File,
    pub after: File,
}

#[derive(Debug, Default)]
pub struct Walked {
    pub names: Vec<Vec<u8>>,
    pub commits: Vec<(usize, Vec<Changed>)>,
}

/// Temporary.
pub fn timing(what: &str) {
    use std::time::{SystemTime, UNIX_EPOCH};
    if std::env::var_os("COMMITSCAPE_TIMINGS").is_some() {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0.0, |d| d.as_secs_f64());
        eprintln!("timing at {:.2}: {what}", at % 1000.0);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Seen {
    AsBefore,
    Value(u32),
}

#[derive(Debug, Clone, Copy, Default)]
struct Node {
    left: u32,
    right: u32,
    when: u32,
    hash: u128,
}

fn mixed(mut x: u64) -> u64 {
    x ^= x >> 30;
    x = x.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x ^= x >> 27;
    x = x.wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

fn hash_of(path: u32, value: u32) -> u128 {
    if value == 0 {
        return 0;
    }
    let key = (u64::from(path) << 32) | u64::from(value);
    let high = mixed(key.wrapping_add(0x9e37_79b9_7f4a_7c15));
    let low = mixed(key.wrapping_add(0x3c6e_f372_fe94_f82a) ^ high.rotate_left(23));
    (u128::from(high) << 64) | u128::from(low)
}

/// What every watched path holds at a commit, as a tree of halves that commits share: two roots with one hash hold the same.
struct States {
    nodes: Vec<Node>,
    depth: u32,
}

impl States {
    fn new(paths: usize) -> States {
        States {
            nodes: vec![Node::default()],
            depth: usize::BITS - paths.saturating_sub(1).leading_zeros(),
        }
    }

    fn node(&self, at: u32) -> Node {
        self.nodes.get(at as usize).copied().unwrap_or_default()
    }

    fn push(&mut self, node: Node) -> u32 {
        self.nodes.push(node);
        (self.nodes.len() - 1) as u32
    }

    fn joined(&mut self, left: u32, right: u32) -> u32 {
        let (l, r) = (self.node(left), self.node(right));
        self.push(Node {
            left,
            right,
            when: l.when.max(r.when),
            hash: l.hash ^ r.hash,
        })
    }

    fn same(&self, a: u32, b: u32) -> bool {
        a == b || self.node(a).hash == self.node(b).hash
    }

    fn get(&self, root: u32, path: u32) -> (u32, u32) {
        let mut at = self.node(root);
        for level in (0..self.depth).rev() {
            at = self.node(if (path >> level) & 1 == 0 {
                at.left
            } else {
                at.right
            });
        }
        (at.left, at.when)
    }

    fn set(&mut self, root: u32, path: u32, value: u32, when: u32) -> u32 {
        self.set_at(root, path, value, when, self.depth)
    }

    fn set_at(&mut self, at: u32, path: u32, value: u32, when: u32, level: u32) -> u32 {
        let Some(below) = level.checked_sub(1) else {
            return self.push(Node {
                left: value,
                right: 0,
                when,
                hash: hash_of(path, value),
            });
        };
        let node = self.node(at);
        if (path >> below) & 1 == 0 {
            let left = self.set_at(node.left, path, value, when, below);
            self.joined(left, node.right)
        } else {
            let right = self.set_at(node.right, path, value, when, below);
            self.joined(node.left, right)
        }
    }

    fn differing(&self, a: u32, b: u32, out: &mut Vec<u32>) {
        self.differing_at(a, b, 0, self.depth, out);
    }

    fn differing_at(&self, a: u32, b: u32, path: u32, level: u32, out: &mut Vec<u32>) {
        if self.same(a, b) {
            return;
        }
        let Some(below) = level.checked_sub(1) else {
            out.push(path);
            return;
        };
        let (x, y) = (self.node(a), self.node(b));
        self.differing_at(x.left, y.left, path, below, out);
        self.differing_at(x.right, y.right, path | (1 << below), below, out);
    }

    fn newest(&mut self, a: u32, b: u32, level: u32) -> u32 {
        if a == b {
            return a;
        }
        let (x, y) = (self.node(a), self.node(b));
        let Some(below) = level.checked_sub(1).filter(|_| x.hash != y.hash) else {
            return if y.when > x.when { b } else { a };
        };
        let left = self.newest(x.left, y.left, below);
        let right = self.newest(x.right, y.right, below);
        if (left, right) == (x.left, x.right) {
            a
        } else if (left, right) == (y.left, y.right) {
            b
        } else {
            self.joined(left, right)
        }
    }
}

#[derive(Default)]
struct Values {
    files: Vec<(u16, Oid)>,
    places: HashMap<(u16, Oid), u32>,
}

impl Values {
    fn seen(&mut self, held: Held) -> Seen {
        match held {
            Held::AsBefore => Seen::AsBefore,
            Held::Nothing => Seen::Value(0),
            Held::File { mode, id } => {
                let files = &mut self.files;
                Seen::Value(*self.places.entry((mode, id)).or_insert_with(|| {
                    files.push((mode, id));
                    files.len() as u32
                }))
            }
        }
    }

    fn file(&self, value: u32) -> File {
        self.files.get((value as usize).checked_sub(1)?).copied()
    }
}

/// The commits `from` reaches, each after every one of its parents; None when a parent is not in the Index.
fn oldest_first(parents: &ParentTable, commits: usize, from: usize) -> Option<Vec<u32>> {
    let mut seen = vec![false; commits];
    let mut order = Vec::new();
    let mut stack = vec![(from as u32, 0usize)];
    *seen.get_mut(from)? = true;
    while let Some((at, next)) = stack.pop() {
        let Some(&parent) = parents.of(at as usize).get(next) else {
            order.push(at);
            continue;
        };
        if parent == NO_PARENT {
            return None;
        }
        stack.push((at, next + 1));
        let slot = seen.get_mut(parent as usize)?;
        if !*slot {
            *slot = true;
            stack.push((parent, 0));
        }
    }
    Some(order)
}

struct History<'a> {
    index: &'a Index,
    parents: &'a ParentTable,
    order: Vec<u32>,
    seen: HashMap<u32, Vec<(u32, Seen)>>,
    values: Values,
}

struct Pass {
    states: States,
    at: Vec<u32>,
    unsure: Vec<(u32, Vec<u32>)>,
}

impl History<'_> {
    fn lookup(&self, commit: u32, paths: Vec<u32>) -> Option<Lookup> {
        let id = |at: u32| self.index.commits.get(at as usize).map(|c| c.id);
        Some(Lookup {
            commit: id(commit)?,
            against: match self.parents.of(commit as usize).first() {
                Some(&p) => Some(id(p)?),
                None => None,
            },
            paths,
        })
    }

    fn look_up<E>(
        &mut self,
        names: &[Vec<u8>],
        asked: Vec<(u32, Vec<u32>)>,
        look: &mut impl FnMut(&[Vec<u8>], &[Lookup]) -> Result<Vec<Vec<Held>>, E>,
    ) -> Option<Vec<(u32, u32, Seen)>> {
        let (commits, lookups): (Vec<u32>, Vec<Lookup>) = asked
            .into_iter()
            .map(|(commit, paths)| Some((commit, self.lookup(commit, paths)?)))
            .collect::<Option<Vec<_>>>()?
            .into_iter()
            .unzip();
        let found = look(names, &lookups).ok()?;
        let mut all = Vec::new();
        for ((commit, lookup), held) in commits.into_iter().zip(&lookups).zip(found) {
            self.learn(commit, &lookup.paths, held, &mut all);
        }
        Some(all)
    }

    fn learn(
        &mut self,
        commit: u32,
        paths: &[u32],
        held: Vec<Held>,
        all: &mut Vec<(u32, u32, Seen)>,
    ) {
        let known = self.seen.entry(commit).or_default();
        for (&path, held) in paths.iter().zip(held) {
            let seen = self.values.seen(held);
            known.push((path, seen));
            all.push((commit, path, seen));
        }
        known.sort_unstable_by_key(|(path, _)| *path);
    }

    /// Works out what every commit holds, oldest first: what its parents hold, with what was looked up in its tree laid over. Where a merge's parents differ on paths nobody looked up, `one` looks them up there and then; without it the side that changed last is taken and the paths are named as unsure.
    fn pass(&mut self, names: &[Vec<u8>], mut one: Option<&mut One<'_>>) -> Option<Pass> {
        let mut states = States::new(names.len());
        let mut at = vec![0u32; self.index.commits.len()];
        let mut unsure = Vec::new();
        let mut differing = Vec::new();
        let mut learnt = Vec::new();
        let table = self.parents;
        for step in 0..self.order.len() {
            let commit = self.order.get(step).copied()?;
            let when = step as u32 + 1;
            let parents = table.of(commit as usize);
            let root = |p: u32| at.get(p as usize).copied().unwrap_or(0);
            let first = parents.first().map_or(0, |&p| root(p));
            let mut now = first;
            differing.clear();
            for &p in parents.iter().skip(1) {
                let other = root(p);
                states.differing(first, other, &mut differing);
                now = states.newest(now, other, states.depth);
            }
            if !differing.is_empty() {
                differing.sort_unstable();
                differing.dedup();
                let known = self.seen.get(&commit).map_or(&[][..], Vec::as_slice);
                let left: Vec<u32> = differing
                    .iter()
                    .copied()
                    .filter(|path| known.binary_search_by_key(path, |(p, _)| *p).is_err())
                    .collect();
                match one.as_mut() {
                    _ if left.is_empty() => {}
                    Some(one) => {
                        let lookup = self.lookup(commit, left)?;
                        let held = one(names, &lookup)?;
                        learnt.clear();
                        self.learn(commit, &lookup.paths, held, &mut learnt);
                    }
                    None => unsure.push((commit, left)),
                }
            }
            let known = self.seen.get(&commit).map_or(&[][..], Vec::as_slice);
            for &(path, seen) in known {
                let value = match seen {
                    Seen::Value(value) => value,
                    Seen::AsBefore => states.get(first, path).0,
                };
                if states.get(now, path).0 == value {
                    continue;
                }
                let since = parents
                    .iter()
                    .map(|&p| states.get(root(p), path))
                    .filter(|(held, _)| *held == value)
                    .map(|(_, since)| since)
                    .max();
                now = states.set(now, path, value, since.unwrap_or(when));
            }
            if let Some(slot) = at.get_mut(commit as usize) {
                *slot = now;
            }
        }
        Some(Pass { states, at, unsure })
    }

    /// The pass in which nothing is left unsure. The first `rounds` guess, and look up on several threads what they were unsure of; when the guesses of the last still turn out wrong, one that guesses nothing ends it.
    fn settled<E>(
        &mut self,
        names: &[Vec<u8>],
        rounds: usize,
        look: &mut impl FnMut(&[Vec<u8>], &[Lookup]) -> Result<Vec<Vec<Held>>, E>,
        one: &mut One<'_>,
    ) -> Option<Pass> {
        for round in 0..rounds {
            let mut pass = self.pass(names, None)?;
            timing(&format!(
                "walk round {round}, unsure of {}",
                pass.unsure.iter().map(|u| u.1.len()).sum::<usize>()
            ));
            if pass.unsure.is_empty() {
                return Some(pass);
            }
            let found = self.look_up(names, std::mem::take(&mut pass.unsure), look)?;
            let held = |commit: u32, path: u32| {
                let root = pass.at.get(commit as usize).copied().unwrap_or(0);
                pass.states.get(root, path).0
            };
            let right = found.iter().all(|&(commit, path, seen)| {
                held(commit, path)
                    == match seen {
                        Seen::Value(value) => value,
                        Seen::AsBefore => self
                            .parents
                            .of(commit as usize)
                            .first()
                            .map_or(0, |&p| held(p, path)),
                    }
            });
            if right {
                return Some(pass);
            }
        }
        let mut asked = 0;
        let mut one = |names: &[Vec<u8>], lookup: &Lookup| {
            asked += 1;
            one(names, lookup)
        };
        let pass = self.pass(names, Some(&mut one));
        timing(&format!("walk last pass, looked up {asked} merges"));
        pass
    }

    fn listed(&self, pass: &Pass, head: u32) -> Vec<(usize, Vec<Changed>)> {
        let root = |c: u32| pass.at.get(c as usize).copied().unwrap_or(0);
        let time = |c: u32| self.index.commits.get(c as usize).map_or(0, |c| c.time);
        let mut met = vec![false; self.index.commits.len()];
        let mut queue = BinaryHeap::from([(time(head), Reverse(0u64), head)]);
        let mut put = 0u64;
        let mut out = Vec::new();
        let mut paths = Vec::new();
        while let Some((_, _, commit)) = queue.pop() {
            let now = root(commit);
            let parents = self.parents.of(commit as usize);
            let same = parents.iter().position(|&p| pass.states.same(root(p), now));
            let followed = match same {
                Some(i) => parents.get(i..=i).unwrap_or(&[]),
                None => parents,
            };
            for &p in followed {
                match met.get_mut(p as usize) {
                    Some(slot) if !*slot => *slot = true,
                    _ => continue,
                }
                put += 1;
                queue.push((time(p), Reverse(put), p));
            }
            if same.is_some() || parents.len() > 1 {
                continue;
            }
            let was = parents.first().map_or(0, |&p| root(p));
            paths.clear();
            pass.states.differing(was, now, &mut paths);
            if paths.is_empty() {
                continue;
            }
            let file = |root: u32, path: u32| self.values.file(pass.states.get(root, path).0);
            out.push((
                commit as usize,
                paths
                    .iter()
                    .map(|&path| Changed {
                        path,
                        before: file(was, path),
                        after: file(now, path),
                    })
                    .collect(),
            ));
        }
        out
    }
}

/// The commits `git log --no-merges --no-renames --raw HEAD -- <the wanted paths>` lists, in its order and with its simplified history, each with what it changed: found from the Index's changes, with `look`, and `one` for a single commit, reading only the trees of the commits that touched a wanted path and of the merges whose parents differ on one. None when the Index does not hold the whole history or a tree could not be read.
pub fn walk<E>(
    index: &Index,
    parents: &ParentTable,
    wanted: impl Fn(&[u8]) -> bool,
    rounds: usize,
    mut look: impl FnMut(&[Vec<u8>], &[Lookup]) -> Result<Vec<Vec<Held>>, E>,
    mut one: impl FnMut(&[Vec<u8>], &Lookup) -> Result<Vec<Held>, E>,
) -> Option<Walked> {
    timing("walk begins");
    let head = index.head_commit?;
    let head = index.commits.iter().position(|c| c.id == head)?;
    if index.history_truncated || !parents.known(index.commits.len()) {
        return None;
    }
    let mut names: Vec<Vec<u8>> = index
        .paths
        .path_names()
        .filter(|(_, name)| wanted(name))
        .map(|(_, name)| name.to_vec())
        .collect();
    names.sort_unstable();
    names.dedup();
    if names.is_empty() {
        return Some(Walked::default());
    }
    let mut held_by: HashMap<u32, Vec<u32>> = HashMap::new();
    for (file, name) in index.paths.iter().chain(index.paths.departures()) {
        if !wanted(name) {
            continue;
        }
        if let Ok(place) = names.binary_search_by(|n| n.as_slice().cmp(name)) {
            held_by.entry(file.0).or_default().push(place as u32);
        }
    }
    let mut watched = vec![false; index.paths.len()];
    for &file in held_by.keys() {
        if let Some(slot) = watched.get_mut(file as usize) {
            *slot = true;
        }
    }
    let order = oldest_first(parents, index.commits.len(), head)?;
    let mut touched: Vec<(u32, Vec<u32>)> = Vec::new();
    for &commit in &order {
        let Some(meta) = index.commits.get(commit as usize) else {
            continue;
        };
        let mut paths: Vec<u32> = index
            .changes_of(meta)
            .iter()
            .filter(|c| watched.get(c.file.idx()).copied().unwrap_or(false))
            .filter_map(|c| held_by.get(&c.file.0))
            .flatten()
            .copied()
            .collect();
        if paths.is_empty() {
            continue;
        }
        paths.sort_unstable();
        paths.dedup();
        touched.push((commit, paths));
    }
    let mut history = History {
        index,
        parents,
        order,
        seen: HashMap::with_capacity(touched.len()),
        values: Values::default(),
    };
    timing(&format!(
        "walk: {} names, {} commits, {} touched",
        names.len(),
        history.order.len(),
        touched.len()
    ));
    history.look_up(&names, touched, &mut look)?;
    timing("walk: looked up the touched");
    let pass = history.settled(&names, rounds, &mut look, &mut |names, lookup| {
        one(names, lookup).ok()
    })?;
    timing("walk settled");
    let commits = history.listed(&pass, head as u32);
    timing(&format!("walk listed {}", commits.len()));
    Some(Walked { names, commits })
}
