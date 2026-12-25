#![allow(clippy::expect_used, clippy::indexing_slicing)]

mod made_up;
mod support;

use std::collections::{HashMap, HashSet};

use commitscape_core::{
    role_of, FileClass, FileHistory, FileId, HeadFile, Index, Oid, PathEvent, RepoIdentity,
};
use commitscape_metrics::facts::{folder_part, Facts, Renumbered, NONE};
use commitscape_metrics::{
    compare_text, is_lockfile, language_of, looks_generated, Analysis, Mainline, Options, Window,
};

use made_up::Dice;

const FOLDERS: [&str; 12] = [
    "src",
    "src.d",
    "src-x",
    "a",
    "A",
    "vendor",
    "docs",
    "node_modules",
    "tests",
    "\u{e9}t\u{e9}",
    "\u{ff61}",
    "\u{1d49c}",
];

const NAMES: [&str; 12] = [
    "a",
    "a.rs",
    "a.rs.snap",
    "b.min.js",
    "Cargo.lock",
    "z.json",
    "test_x.py",
    "README.md",
    "Makefile",
    "\u{e9}.go",
    "\u{ff61}.go",
    "\u{1d49c}.go",
];

const CLASSES: [FileClass; 5] = [
    FileClass::Source,
    FileClass::Prose,
    FileClass::Generated,
    FileClass::Vendored,
    FileClass::Binary,
];

fn path(dice: &mut Dice, letters: usize) -> Vec<u8> {
    let mut out = Vec::new();
    for _ in 0..dice.below(4) {
        let known = FOLDERS.len() - 2 + letters.min(2);
        out.extend_from_slice(FOLDERS[dice.below(known)].as_bytes());
        if letters > 2 && dice.one_in(4) {
            out.push(0xfe + dice.below(2) as u8);
        }
        out.push(b'/');
    }
    let known = NAMES.len() - 2 + letters.min(2);
    out.extend_from_slice(NAMES[dice.below(known)].as_bytes());
    if letters > 2 && dice.one_in(6) {
        out.push(0xfe + dice.below(2) as u8);
    }
    out
}

fn made(seed: u64) -> Index {
    let dice = &mut Dice::new(seed ^ 0x7a7);
    let mut index = Index::empty(RepoIdentity {
        git_dir: "/test/.git".into(),
    });
    let mut known: HashSet<Vec<u8>> = HashSet::new();
    let many = [0, 1, 30, 9_000][(seed % 4) as usize];
    for _ in 0..many {
        let path = path(dice, (seed / 4 % 4) as usize);
        if !known.insert(path.clone()) {
            continue;
        }
        let id = index.paths.push_path(&path);
        let file = index.paths.record(PathEvent::Added(id));
        index.file_history.push(FileHistory::default());
        if dice.one_in(5) {
            index.paths.record(PathEvent::Deleted(id));
            continue;
        }
        index.head.push(HeadFile {
            file,
            path: id,
            blob: Oid::ZERO,
            bytes: 10,
            loc: dice.below(90) as u32,
            indent_levels: 0,
            indent_mean: 0.0,
            indent_stddev: 0.0,
            class: *dice.pick(&CLASSES),
        });
    }
    index
}

fn each(check: impl Fn(&Index, &Facts, &str)) {
    for seed in 0..32 {
        let index = made(seed);
        let facts = Facts::of(&index, Mainline::of(&[]), None);
        check(&index, &facts, &format!("seed {seed}"));
    }
}

fn files(index: &Index) -> impl Iterator<Item = (FileId, &[u8])> {
    let ids = (0..index.paths.len() as u32).map(FileId);
    ids.map(|f| (f, index.paths.path(f).expect("a path")))
}

#[test]
fn the_files_of_head_are_listed_in_the_order_of_their_text() {
    let mut plain = 0;
    for seed in 0..32 {
        let index = made(seed);
        let facts = Facts::of(&index, Mainline::of(&[]), None);
        let path = |row: &u32| index.paths.path(index.head[*row as usize].file);
        let path = |row: &u32| path(row).expect("a path");
        let mut rows: Vec<u32> = (0..index.head.len() as u32).collect();
        rows.sort_by(|a, b| compare_text(path(a), path(b)));
        let listing = facts.listing(&index);
        assert_eq!(listing.rows, rows, "seed {seed}");
        if listing.is_plain {
            plain += usize::from(rows.len() > 1);
            rows.sort_by_key(|row| path(row));
            assert_eq!(listing.rows, rows, "seed {seed}");
        }
    }
    assert!(plain > 0);
}

#[test]
fn folders_are_numbered_once_and_after_the_one_around_them() {
    each(|index, facts, at| {
        let folders = facts.folders(index);
        let mut texts = HashSet::new();
        for folder in 0..folders.len() as u32 {
            let path = folders.path(index, folder);
            assert!(texts.insert(path), "{at}");
            assert_eq!(folders.end(folder), path.len(), "{at}");
            let Some(around) = folders.around(folder) else {
                assert_eq!((folder, path), (0, &[][..]), "{at}");
                continue;
            };
            assert!(around < folder, "{at}");
            let name = folders.name(index, folder);
            let whole = [folders.path(index, around), name].concat();
            assert_eq!(whole, path, "{at}");
            assert_eq!(name.iter().position(|&b| b == b'/'), Some(name.len() - 1));
        }
        for (file, path) in files(index) {
            let own = folders.of(file);
            assert_eq!(folders.path(index, own), folder_part(path), "{at}");
            let mut slashes = path.iter().filter(|&&b| b == b'/').count();
            slashes += 1;
            assert_eq!(folders.up(own).count(), slashes, "{at}");
        }
    });
}

#[test]
fn some_folders_are_numbered_as_they_are_asked_for() {
    each(|index, facts, at| {
        let folders = facts.folders(index);
        let mut plain: HashMap<Vec<u8>, u32> = HashMap::from([(Vec::new(), 0)]);
        let mut numbered = Renumbered::of(folders);
        let mut arounds = vec![NONE];
        for (file, path) in files(index).filter(|(f, _)| f.0 % 3 != 0) {
            let ends = path.iter().enumerate().filter(|(_, &b)| b == b'/');
            for (end, _) in ends {
                let next = plain.len() as u32;
                plain.entry(path[..=end].to_vec()).or_insert(next);
            }
            let own = numbered.number(folders, folders.of(file), |folder, around| {
                let path = folders.path(index, folder);
                assert_eq!(plain[path], arounds.len() as u32, "{at}");
                assert_eq!(plain[folder_part(&path[..path.len() - 1])], around, "{at}");
                arounds.push(around);
                arounds.len() as u32 - 1
            });
            assert_eq!(plain[folder_part(path)], own, "{at}");
        }
        assert_eq!(plain.len(), arounds.len(), "{at}");
    });
}

#[test]
fn each_folder_has_what_the_ones_around_it_hand_down() {
    each(|index, facts, at| {
        let folders = facts.folders(index);
        let own = |(deep, sum): (usize, usize), name: &[u8]| (deep + 1, sum * 7 + name.len());
        let found = folders.handed_down(index, (0, 0), own);
        assert_eq!(found.len(), folders.len(), "{at}");
        for (folder, found) in (0u32..).zip(found) {
            let path = folders.path(index, folder);
            let names = path.split(|&b| b == b'/');
            let names: Vec<&[u8]> = names.take(folders.up(folder).count() - 1).collect();
            let plain = names.into_iter().fold((0, 0), own);
            assert_eq!(found, plain, "{at}");
        }
    });
}

#[test]
fn each_files_columns_say_what_its_whole_path_says() {
    each(|index, facts, at| {
        let columns = facts.files(index);
        let head: HashMap<FileId, usize> = index
            .head
            .iter()
            .enumerate()
            .map(|(row, h)| (h.file, row))
            .collect();
        for (file, path) in files(index) {
            let row = head.get(&file).copied();
            let class = row.map(|row| index.head[row].class);
            let generated = match class {
                Some(c) => matches!(c, FileClass::Generated | FileClass::Vendored),
                None => looks_generated(path),
            };
            assert_eq!(columns.role_of(file), role_of(path), "{at}");
            assert_eq!(columns.class[file.idx()], class, "{at}");
            assert_eq!(columns.is_skipped(file), generated || is_lockfile(path));
            let language = columns.language_named(columns.language[file.idx()]);
            assert_eq!(language, language_of(path), "{at}");
            assert_eq!(columns.is_data(file), path.ends_with(b".json"), "{at}");
            let found = columns.head[file.idx()];
            assert_eq!((found != NONE).then_some(found as usize), row, "{at}");
        }
    });
}

#[test]
fn languages_are_counted_as_each_files_name_says() {
    each(|index, _, at| {
        let a = Analysis::on(index, &[], Window::all(0), Options::default());
        let found = a.languages();
        let mut plain: HashMap<Option<&str>, (u32, u64)> = HashMap::new();
        for h in index.head.iter().filter(|h| h.class.is_code()) {
            let path = index.paths.path(h.file).expect("a path");
            let own = plain.entry(language_of(path)).or_default();
            own.0 += 1;
            own.1 += u64::from(h.loc);
        }
        let none = plain.remove(&None).unwrap_or_default();
        let others = found.data_files + found.other_files;
        assert_eq!(others, none.0, "{at}");
        assert_eq!(found.data_lines + found.other_lines, none.1, "{at}");
        let listed: HashMap<Option<&str>, (u32, u64)> = found
            .languages
            .iter()
            .map(|l| (Some(l.name), (l.files, l.lines)))
            .collect();
        assert_eq!(listed.len(), found.languages.len(), "{at}");
        assert_eq!(listed, plain, "{at}");
    });
}
