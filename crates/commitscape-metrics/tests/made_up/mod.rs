#![allow(dead_code)]

use commitscape_core::{CoAuthor, CommitFlags, CommitKind, FileClass, Index, SignatureId};
use commitscape_metrics::{Options, Window, ON_MAINLINE};

use crate::support::{c, index, C, DAY, EPOCH, H};

pub struct Dice(u64);

impl Dice {
    pub fn new(seed: u64) -> Dice {
        Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1)
    }

    pub fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 33) as usize % n.max(1)
    }

    pub fn one_in(&mut self, n: usize) -> bool {
        self.below(n) == 0
    }

    pub fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        from.get(self.below(from.len())).expect("something to pick")
    }
}

const FOLDERS: [&str; 10] = [
    "",
    "src/",
    "src/ui/",
    "src/ui/deep/",
    "docs/",
    "tests/",
    "a/",
    "a.b/",
    "\u{e9}t\u{e9}/",
    "vendor/lib/",
];

const NAMES: [&str; 12] = [
    "x.rs",
    "a.rs",
    "b.test.ts",
    "README.md",
    "Cargo.lock",
    "package.json",
    "\u{fc}ber.py",
    "\u{ff61}.go",
    "\u{1d49c}.go",
    "z.min.js",
    "ci.yml",
    "main.c",
];

const SUBJECTS: [&str; 12] = [
    "",
    "feat(parser): a thing",
    "fix(Parser)!: another",
    "[DevTools] Fix a crash",
    "mm/slab: add a cache",
    "\u{c9}tude: remove it",
    "Update x to v1.2",
    "Tweak things",
    "Revert \"Tweak things\"",
    "docs: say more",
    "[WIP] Add tests for it",
    "net: dsa: add support",
];

const CLASSES: [FileClass; 7] = [
    FileClass::Source,
    FileClass::Source,
    FileClass::Source,
    FileClass::Prose,
    FileClass::Generated,
    FileClass::Vendored,
    FileClass::Binary,
];

pub struct MadeUp {
    pub index: Index,
    pub mainline: Vec<u8>,
    pub options: Options,
}

/// A history of `commits` commits by people and Bots, with merges, Bulk Commits, co-authors, commits of the same second, files changed twice in one commit, and a Mainline that leaves some commits out.
pub fn history(seed: u64, commits: usize) -> MadeUp {
    let dice = &mut Dice::new(seed);
    let paths: Vec<String> = FOLDERS
        .iter()
        .flat_map(|f| NAMES.iter().map(move |n| format!("{f}{n}")))
        .collect();
    let people: Vec<String> = (0..12)
        .map(|n| match n % 6 {
            5 => format!("robot{n}[bot] <robot{n}@x.org>"),
            _ => format!("p{n}@x.org"),
        })
        .collect();
    let touched: Vec<Vec<&str>> = (0..commits)
        .map(|_| {
            let files = match dice.below(12) {
                0 => 0,
                1 => 6 + dice.below(9),
                _ => 1 + dice.below(4),
            };
            (0..files).map(|_| dice.pick(&paths).as_str()).collect()
        })
        .collect();
    let days = (commits / 4).max(3);
    let made: Vec<C<'_>> = touched
        .iter()
        .map(|files| {
            let lines = files
                .iter()
                .map(|_| (dice.below(400) as u32, dice.below(500) as u32))
                .collect();
            let who = dice.below(people.len()).min(dice.below(people.len()));
            C {
                merge: dice.one_in(6),
                clock: 3_600 * dice.below(24) as i64,
                offset_minutes: *dice.pick(&[0, 0, 0, 330, 330, -420, 60]),
                kind: *dice.pick(&CommitKind::EVERY),
                lines,
                author_delta: -(dice.below(9 * 86_400) as i32),
                subject: dice.pick(&SUBJECTS),
                ..c(
                    dice.below(days) as i64,
                    people.get(who).expect("a person"),
                    files,
                )
            }
        })
        .collect();
    let head: Vec<H<'_>> = paths
        .iter()
        .filter_map(|path| {
            (!dice.one_in(4)).then(|| H {
                path,
                loc: dice.below(9) as u32 * 100,
                indent: dice.below(50) as u32,
                class: *dice.pick(&CLASSES),
            })
        })
        .collect();
    let mut index = index(&made, &head);
    let signatures = index.authors.signature_count();
    let mut helped = Vec::new();
    for commit in index.commits.iter_mut() {
        if dice.one_in(30) {
            commit.flags = commit.flags.with(CommitFlags::BULK);
        }
        if dice.one_in(20) {
            commit.flags = commit.flags.with(CommitFlags::BLAME_IGNORED);
        }
        if dice.one_in(5) {
            for _ in 0..1 + dice.below(3) {
                helped.push(CoAuthor {
                    commit: commit.id,
                    signature: SignatureId(dice.below(signatures) as u32),
                });
            }
        }
    }
    index.co_authors = helped;
    let left_out = [0, 1, 3, 10, usize::MAX];
    let mainline = match *dice.pick(&left_out) {
        0 => Vec::new(),
        1 => vec![1; index.commits.len()],
        usize::MAX => vec![ON_MAINLINE; index.commits.len()],
        n => (0..index.commits.len())
            .map(|_| if dice.one_in(n) { 2 } else { ON_MAINLINE | 1 })
            .collect(),
    };
    MadeUp {
        index,
        mainline,
        options: Options {
            max_changeset_size: 5,
            coupling_support: 1 + dice.below(3) as u32,
            ownership_min_commits: dice.below(4) as u32,
        },
    }
}

/// Windows of every sort over a history: all of it, none of it, whole days, and ones that start or end on a commit's own second or beside it.
pub fn windows(seed: u64, index: &Index, many: usize) -> Vec<Window> {
    let dice = &mut Dice::new(seed ^ 0xabcd);
    let last = index.commits.last().map_or(EPOCH, |c| c.time);
    let first = index.commits.first().map_or(EPOCH, |c| c.time);
    let mut out = vec![
        Window::all(last),
        Window::all(last + 400 * DAY),
        Window::all(first - 1),
        Window::last(30, last),
        Window {
            from: Some(last + 1),
            to: last,
        },
        Window {
            from: Some(first),
            to: first,
        },
    ];
    for _ in 0..many {
        let mut moment = || {
            let at = dice.below(index.commits.len());
            let time = index.commits.get(at).map_or(EPOCH, |c| c.time);
            time + dice.below(3) as i64 - 1
        };
        let (a, b) = (moment(), moment());
        out.push(Window {
            from: Some(a.min(b)),
            to: a.max(b),
        });
        out.push(Window::all(a));
    }
    out
}

pub const SEEDS: std::ops::Range<u64> = 0..40;

/// Histories of several sizes: none, one commit, a few, hundreds, and one long enough to be split between threads.
pub fn every() -> impl Iterator<Item = (u64, MadeUp)> {
    SEEDS.map(|seed| {
        let commits = match seed {
            0 => 0,
            1 => 1,
            2 => 13_000,
            n if n % 2 == 0 => 40,
            _ => 400,
        };
        (seed, history(seed, commits))
    })
}
