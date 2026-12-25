use std::cmp::Reverse;
use std::sync::Arc;

use commitscape_core::{FileId, Index};
use commitscape_metrics::facts::{each_once, folder_part, Track};
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::{role_of, Analysis, CoupledPair, Coupling, Role};
use serde::Serialize;
use serde_json::Value;

use super::super::files::text_order;
use super::{rounded, share, Strength, COUPLED_WEAK};
use crate::api::{self, role_word};
use crate::lists::Row;

pub const GROUP_DEGREE: f64 = 0.8;

pub const GROUP_FILES: usize = 3;

pub const GROUP_FILES_SHOWN: usize = 100;

const STEM_INSIDE: usize = 6;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum CouplingKind {
    TestWithSource,
    SameGroup,
    Pair,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CoupledGroup {
    pub folder: String,
    pub role: String,
    pub file_count: u32,
    pub files: Vec<String>,
    pub together: u32,
    pub commits: u32,
    pub degree: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CoupledFile {
    pub path: String,
    pub role: String,
    pub partners: u32,
    pub strong: u32,
    pub cross_folder: u32,
    pub strongest: String,
    pub strongest_role: String,
    pub strongest_degree: f64,
    pub strongest_together: u32,
}

#[derive(Debug, Clone, Default)]
pub struct Groups {
    pub of: QuickMap<FileId, usize>,
    pub members: Vec<Vec<FileId>>,
}

impl Groups {
    /// Whether two files are in the same group.
    pub fn same(&self, a: FileId, b: FileId) -> bool {
        matches!((self.of.get(&a), self.of.get(&b)), (Some(x), Some(y)) if x == y)
    }
}

/// The groups of a span and the coupling support its pairs were found with.
struct Kept(u32, Arc<Groups>);

/// The groups of files that all change together in the Window `a` is over, from the pairs its Change Coupling lists: sets of at least three files in which every two have a degree of 0.8 or more, found greedily from the file with the most such partners, each file in one group at most.
pub fn groups_of(a: &Analysis<'_>, pairs: &[CoupledPair]) -> Arc<Groups> {
    let support = a.options().coupling_support;
    let make = || Arc::new(grouped(a, pairs));
    let kept = a
        .facts()
        .for_span(a.span(), || Kept(support, make()));
    if kept.0 == support {
        kept.1.clone()
    } else {
        make()
    }
}

fn grouped(a: &Analysis<'_>, pairs: &[CoupledPair]) -> Groups {
    let rank = &a.order().rank;
    let mut next: QuickMap<FileId, Vec<FileId>> = QuickMap::default();
    for p in pairs.iter().filter(|p| p.jaccard >= GROUP_DEGREE) {
        next.entry(p.first).or_default().push(p.second);
        next.entry(p.second).or_default().push(p.first);
    }
    for linked in next.values_mut() {
        linked.sort_unstable();
    }
    let place = |f: &FileId| rank.get(f.idx()).copied();
    let order = |f: &FileId| (Reverse(next.get(f).map_or(0, Vec::len)), place(f));
    let mut seeds: Vec<FileId> = next.keys().copied().collect();
    seeds.sort_unstable_by_key(order);
    let mut out = Groups::default();
    for seed in seeds {
        if out.of.contains_key(&seed) {
            continue;
        }
        let linked = next.get(&seed).map(Vec::as_slice).unwrap_or_default();
        let mut candidates: Vec<FileId> = linked
            .iter()
            .filter(|f| !out.of.contains_key(f))
            .copied()
            .collect();
        candidates.sort_unstable_by_key(order);
        let mut clique = vec![seed];
        for c in candidates {
            let linked = next.get(&c).map(Vec::as_slice).unwrap_or_default();
            if clique.iter().all(|m| linked.binary_search(m).is_ok()) {
                clique.push(c);
            }
        }
        if clique.len() >= GROUP_FILES {
            let at = out.members.len();
            for &f in &clique {
                out.of.insert(f, at);
            }
            clique.sort_unstable_by_key(place);
            out.members.push(clique);
        }
    }
    out
}

fn name_stem(path: &[u8]) -> String {
    let path = String::from_utf8_lossy(path).to_ascii_lowercase();
    let name = path.rsplit('/').next().unwrap_or(&path);
    let base = name.split('.').next().unwrap_or(name);
    base.to_string()
}

fn tested_stem(stem: &str) -> String {
    let mut s = stem.to_string();
    for suffix in [
        "-test", "_test", "-tests", "_tests", "-spec", "_spec", "test", "tests", "spec",
    ] {
        if let Some(rest) = s.strip_suffix(suffix) {
            if !rest.is_empty() {
                s = rest.to_string();
                break;
            }
        }
    }
    for prefix in ["test_", "test-", "tests_", "spec_"] {
        if let Some(rest) = s.strip_prefix(prefix) {
            if !rest.is_empty() {
                s = rest.to_string();
                break;
            }
        }
    }
    s
}

/// Whether two paths are a test and the source it tests: one has the Test Role and the other not, and the test's name, without its test words (`-test`, `_spec`, `Test`, `test_`…) and everything after its first dot, is the source's name to its first dot, or ends or starts with it when that is six letters or more.
pub fn test_with_source(a: &[u8], b: &[u8]) -> bool {
    let (test, source) = match (role_of(a) == Role::Test, role_of(b) == Role::Test) {
        (true, false) => (a, b),
        (false, true) => (b, a),
        _ => return false,
    };
    let tested = tested_stem(&name_stem(test));
    let source = name_stem(source);
    !source.is_empty()
        && (tested == source
            || (source.len() >= STEM_INSIDE
                && (tested.ends_with(&source) || tested.starts_with(&source))))
}

/// The kind of a coupled pair: files of one group, a test with the source it tests, or a pair.
pub fn kind_of(a: &Analysis<'_>, groups: &Groups, x: FileId, y: FileId) -> CouplingKind {
    let is_test = |f: FileId| a.files().role_of(f) == Role::Test;
    let path = |f: FileId| a.index().paths.path(f).unwrap_or_default();
    if groups.same(x, y) {
        CouplingKind::SameGroup
    } else if is_test(x) != is_test(y) && test_with_source(path(x), path(y)) {
        CouplingKind::TestWithSource
    } else {
        CouplingKind::Pair
    }
}

fn common_folder<'p>(paths: impl Iterator<Item = &'p [u8]>) -> Vec<u8> {
    let mut common: Option<Vec<u8>> = None;
    for p in paths {
        let dir = folder_part(p);
        common = Some(match common {
            None => dir.to_vec(),
            Some(c) => {
                let same = c.iter().zip(dir).take_while(|(x, y)| x == y).count();
                let cut = c
                    .get(..same)
                    .unwrap_or_default()
                    .iter()
                    .rposition(|&b| b == b'/')
                    .map_or(0, |i| i + 1);
                c.get(..cut).unwrap_or_default().to_vec()
            }
        });
    }
    common.unwrap_or_default()
}

fn most_role(paths: &[&[u8]]) -> Role {
    let mut counted: Vec<(Role, usize)> = Vec::new();
    for p in paths {
        let r = role_of(p);
        match counted.iter_mut().find(|(x, _)| *x == r) {
            Some((_, n)) => *n += 1,
            None => counted.push((r, 1)),
        }
    }
    counted
        .into_iter()
        .max_by(|a, b| {
            a.1.cmp(&b.1).then_with(|| {
                let at = |r: Role| Role::EVERY.iter().position(|e| *e == r);
                at(b.0).cmp(&at(a.0))
            })
        })
        .map_or(Role::Code, |(r, _)| r)
}

/// How many of the Window's counted commits by people touched every one of some files, and how many touched any.
fn touched_by(a: &Analysis<'_>, files: &[FileId]) -> (u32, u32) {
    let track = a.track();
    let mut touched: Vec<u32> = Vec::new();
    for f in files {
        let theirs = |&p: &u32| {
            let who = track.who.get(p as usize).copied();
            track.is_counted(p as usize) && who.and_then(Track::person).is_some()
        };
        touched.extend(each_once(a.by_file().within(f.idx(), a.span())).filter(theirs));
    }
    touched.sort_unstable();
    let (mut every, mut any) = (0u32, 0u32);
    for same in touched.chunk_by(|x, y| x == y) {
        any += 1;
        every += u32::from(same.len() == files.len());
    }
    (every, any)
}

/// One row per group of files that all change together: its folder (the deepest one holding every file), the Role most of its files have, its files (the first 100), how many commits people made in the Window touched every one of them and how many touched any, and the lowest degree between two of them; most files first.
pub fn group_rows(a: &Analysis<'_>, coupling: &Coupling, groups: &Groups) -> Vec<CoupledGroup> {
    let index = a.index();
    let mut lowest = vec![1.0f64; groups.members.len()];
    for p in &coupling.pairs {
        if let (Some(&g), true) = (groups.of.get(&p.first), groups.same(p.first, p.second)) {
            if let Some(l) = lowest.get_mut(g) {
                *l = l.min(p.jaccard);
            }
        }
    }
    let mut rows: Vec<CoupledGroup> = groups
        .members
        .iter()
        .enumerate()
        .map(|(g, members)| {
            let paths: Vec<&[u8]> = members
                .iter()
                .filter_map(|&f| index.paths.path(f))
                .collect();
            let (together, commits) = touched_by(a, members);
            CoupledGroup {
                folder: String::from_utf8_lossy(&common_folder(paths.iter().copied())).into_owned(),
                role: most_role(&paths).word().to_string(),
                file_count: members.len() as u32,
                files: paths
                    .iter()
                    .take(GROUP_FILES_SHOWN)
                    .map(|p| String::from_utf8_lossy(p).into_owned())
                    .collect(),
                together,
                commits,
                degree: rounded(lowest.get(g).copied().unwrap_or(0.0)),
            }
        })
        .collect();
    rows.sort_by(|x, y| {
        y.file_count
            .cmp(&x.file_count)
            .then(y.together.cmp(&x.together))
            .then_with(|| x.folder.cmp(&y.folder))
    });
    rows
}

/// A file coupled to others, as its list is cut: `best` is its strongest partner, with their degree and how many commits changed both.
pub struct Linked<'i> {
    index: &'i Index,
    file: FileId,
    role: Role,
    partners: u32,
    strong: u32,
    cross: u32,
    best: (FileId, f64, u32),
}

impl Linked<'_> {
    fn path(&self) -> &[u8] {
        self.index.paths.path(self.file).unwrap_or_default()
    }

    /// The whole row of the file.
    pub fn row(&self) -> CoupledFile {
        let (best, degree, together) = self.best;
        let strongest = self.index.paths.path(best).unwrap_or_default();
        CoupledFile {
            path: String::from_utf8_lossy(self.path()).into_owned(),
            role: self.role.word().to_string(),
            partners: self.partners,
            strong: self.strong,
            cross_folder: self.cross,
            strongest: String::from_utf8_lossy(strongest).into_owned(),
            strongest_role: role_word(strongest),
            strongest_degree: rounded(degree),
            strongest_together: together,
        }
    }
}

impl Row for Linked<'_> {
    fn json(&self) -> Value {
        serde_json::to_value(self.row()).unwrap_or_default()
    }

    fn is_under(&self, prefix: &str) -> bool {
        String::from_utf8_lossy(self.path()).starts_with(prefix)
    }

    fn roles(&self) -> [Option<Role>; 2] {
        [Some(self.role), None]
    }
}

/// The files coupled to the most other files, pairs of one group aside: how many partners each has, how many strongly and across folders, and its strongest partner; most partners first.
pub fn linked<'i>(a: &Analysis<'i>, coupling: &Coupling, groups: &Groups) -> Vec<Linked<'i>> {
    let index = a.index();
    let mut by: QuickMap<FileId, Linked<'i>> = QuickMap::default();
    for p in coupling
        .pairs
        .iter()
        .filter(|p| !groups.same(p.first, p.second))
    {
        for (me, other) in [(p.first, p.second), (p.second, p.first)] {
            let t = by.entry(me).or_insert_with(|| Linked {
                index,
                file: me,
                role: a.files().role_of(me),
                partners: 0,
                strong: 0,
                cross: 0,
                best: (other, p.jaccard, p.both),
            });
            t.partners += 1;
            if Strength::of(p.jaccard) == Some(Strength::Strong) {
                t.strong += 1;
            }
            if p.cross_directory {
                t.cross += 1;
            }
            let (_, degree, together) = t.best;
            if p.jaccard > degree || (p.jaccard == degree && p.both > together) {
                t.best = (other, p.jaccard, p.both);
            }
        }
    }
    let mut rows: Vec<Linked<'i>> = by.into_values().collect();
    rows.sort_unstable_by(|x, y| {
        y.partners
            .cmp(&x.partners)
            .then(y.strong.cmp(&x.strong))
            .then_with(|| rounded(y.best.1).total_cmp(&rounded(x.best.1)))
            .then_with(|| text_order(x.path(), y.path()))
            .then(x.file.cmp(&y.file))
    });
    rows
}

/// The files one file changes with, from its own commits people made in the Window: each file at HEAD in at least the coupling support of them and in at least 15% of them, with that share, the share of the partner's own commits, the degree, the strength of the share and the kind of pair (files of one group by the Window's Change Coupling `coupling`); the most often first.
pub fn file_partners(
    a: &Analysis<'_>,
    coupling: &Coupling,
    file: FileId,
) -> (u32, Vec<api::Coupled>) {
    let index = a.index();
    let found = a.changes_with(file);
    let groups = groups_of(a, &coupling.pairs);
    let mut rows: Vec<api::Coupled> = found
        .partners
        .iter()
        .filter_map(|p| {
            let of_mine = share(p.together, found.commits);
            if of_mine < COUPLED_WEAK {
                return None;
            }
            let path = index.paths.path(p.file).unwrap_or_default();
            let either = found.commits + p.commits - p.together;
            Some(api::Coupled {
                path: String::from_utf8_lossy(path).into_owned(),
                role: role_word(path),
                together: p.together,
                degree: share(p.together, either),
                share: of_mine,
                partner_share: share(p.together, p.commits),
                strength: Strength::of(of_mine).unwrap_or(Strength::Weak),
                kind: kind_of(a, &groups, file, p.file),
            })
        })
        .collect();
    rows.sort_by(|x, y| {
        y.share
            .total_cmp(&x.share)
            .then(y.together.cmp(&x.together))
            .then_with(|| x.path.cmp(&y.path))
    });
    (found.commits, rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_test_goes_with_the_source_of_its_name() {
        let yes: [(&str, &str); 6] = [
            (
                "src/__tests__/ReactHooks-test.internal.js",
                "src/ReactHooks.js",
            ),
            ("tests/parser.rs", "src/parser.rs"),
            ("pkg/foo_test.go", "pkg/foo.go"),
            ("tests/test_views.py", "app/views.py"),
            ("src/test/java/FooTest.java", "src/main/java/Foo.java"),
            (
                "__tests__/ESLintRulesOfHooks-test.js",
                "src/rules/RulesOfHooks.ts",
            ),
        ];
        for (t, s) in yes {
            assert!(test_with_source(t.as_bytes(), s.as_bytes()), "{t} {s}");
            assert!(test_with_source(s.as_bytes(), t.as_bytes()), "{s} {t}");
        }
        let no: [(&str, &str); 4] = [
            ("src/a.js", "src/b.js"),
            ("tests/a.rs", "tests/b.rs"),
            ("src/__tests__/ReactDOM-test.js", "src/ReactDOMRoot.js"),
            ("tests/io.rs", "src/pio.rs"),
        ];
        for (t, s) in no {
            assert!(!test_with_source(t.as_bytes(), s.as_bytes()), "{t} {s}");
        }
    }

    #[test]
    fn a_groups_folder_is_the_deepest_one_holding_every_file() {
        let paths: [&[u8]; 3] = [b"a/b/c/x.js", b"a/b/d/y.js", b"a/b/z.js"];
        assert_eq!(common_folder(paths.iter().copied()), b"a/b/".to_vec());
        let apart: [&[u8]; 2] = [b"ab/x.js", b"ac/y.js"];
        assert_eq!(common_folder(apart.iter().copied()), Vec::<u8>::new());
    }
}
