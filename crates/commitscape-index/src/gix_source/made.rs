#![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

/// Numbers that look random and are the same for the same seed.
pub(crate) struct Random(u64);

impl Random {
    pub fn new(seed: u64) -> Random {
        Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1)
    }

    pub fn roll(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    pub fn below(&mut self, n: usize) -> usize {
        (self.roll() >> 16) as usize % n
    }

    fn one_in(&mut self, n: usize) -> bool {
        self.below(n) == 0
    }
}

/// Runs git in a folder and returns what it printed.
pub(crate) fn git(dir: &Path, args: &[&str]) -> String {
    fed(dir, args, Vec::new())
}

fn fed(dir: &Path, args: &[&str], input: Vec<u8>) -> String {
    let mut child = Command::new("git")
        .current_dir(dir)
        .args(["-c", "gc.auto=0", "-c", "protocol.file.allow=always"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("git");
    let mut stdin = child.stdin.take().expect("its input");
    let feeding = std::thread::spawn(move || stdin.write_all(&input));
    let out = child.wait_with_output().expect("git");
    let _ = feeding.join();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

const FOLDERS: &[&str] = &[
    "",
    "",
    "src/",
    "src/",
    "src/deep/",
    "src/deep/down/",
    "src/deep/down/here/",
    "src.d/",
    "src-old/",
    "a/",
    "a/a/",
    "a/a/a/",
    "docs/",
    "test/fixtures/",
];

const NAMES: &[&str] = &[
    "a",
    "a.rs",
    "a-b",
    "a b",
    "a0",
    "b",
    "main.rs",
    "main.rs.orig",
    "mod.rs",
    "read_me.md",
    "very_long_name_of_a_file_that_is_written_often.rs",
    "very_long_name_of_a_file_that_is_written_rarely.rs",
    "\u{e9}t\u{e9}.txt",
    "100644 b",
    "z",
];

const PEOPLE: &[&[u8]] = &[
    b"Ada Lovelace <ada@example.com>",
    b"Ada Lovelace <ada@home.example>",
    b"Bob <bob@example.com>",
    b"J\xf6rg <joerg@example.com>",
    b"<nameless@example.com>",
    b"No Address <>",
    b"  Spaced   Out  < spaced@example.com >",
];

const MESSAGES: &[&[u8]] = &[
    b"fix: the walk\n",
    b"feat(tree): read it in place\n\nWith a body.\n",
    b"Add a file",
    b"",
    b"\n\nstarts with nothing\n",
    b"  trimmed  \r\n\r\nbody\n",
    b"docs: pair on it\n\nCo-authored-by: Bob <bob@example.com>\nco-authored-by: Ada Lovelace <ada@example.com>\n",
    b"not \xff\xfe UTF-8\n\nCo-Authored-By: J\xf6rg <joerg@example.com>\n",
    b"Merge branch 'a' into b\n",
    b"a subject much longer than what is kept of one, and so cut off: a subject much longer than what is kept of one, and so cut off: a subject much longer than what is kept of one, and so cut off: \xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\n",
];

type Files = BTreeMap<String, (&'static str, String)>;

struct Writing {
    out: Vec<u8>,
    marks: usize,
    texts: Vec<(usize, String)>,
}

impl Writing {
    fn line(&mut self, text: &str) {
        self.out.extend_from_slice(text.as_bytes());
        self.out.push(b'\n');
    }

    fn data(&mut self, bytes: &[u8]) {
        self.line(&format!("data {}", bytes.len()));
        self.out.extend_from_slice(bytes);
        self.out.push(b'\n');
    }

    fn blob(&mut self, text: String) -> String {
        self.marks += 1;
        let mark = self.marks;
        self.line("blob");
        self.line(&format!("mark :{mark}"));
        self.data(text.as_bytes());
        self.texts.push((mark, text));
        format!(":{mark}")
    }

    fn edited(&mut self, random: &mut Random) -> String {
        let made = self.texts.len();
        if made == 0 || random.one_in(6) {
            let lines = 1 + random.below(60);
            let text = (0..lines)
                .map(|n| format!("line {n} of text {made}, {}\n", random.below(9)))
                .collect();
            return self.blob(text);
        }
        let near = random.below(made.min(12));
        let (mark, text) = &self.texts[made - 1 - near];
        if random.one_in(8) {
            return format!(":{mark}");
        }
        let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
        let at = random.below(lines.len());
        lines[at] = format!("line {at} written again, {}", random.below(1000));
        self.blob(lines.iter().map(|l| format!("{l}\n")).collect())
    }
}

fn change(files: &mut Files, writing: &mut Writing, random: &mut Random) {
    let named = |random: &mut Random| {
        format!(
            "{}{}",
            FOLDERS[random.below(FOLDERS.len())],
            NAMES[random.below(NAMES.len())]
        )
    };
    let known: Vec<String> = files.keys().cloned().collect();
    match random.below(20) {
        0..=2 => {
            let text = writing.edited(random);
            let mode = ["100644", "100644", "100755", "120000"][random.below(4)];
            files.insert(named(random), (mode, text));
        }
        _ if known.is_empty() => {}
        3 => {
            files.remove(&known[random.below(known.len())]);
        }
        4 => {
            let from = &known[random.below(known.len())];
            if let Some(file) = files.remove(from) {
                files.insert(named(random), file);
            }
        }
        5 => {
            let from = FOLDERS[random.below(FOLDERS.len())];
            let to = FOLDERS[random.below(FOLDERS.len())];
            for path in known
                .iter()
                .filter(|p| !from.is_empty() && p.starts_with(from))
            {
                if let Some(file) = files.remove(path) {
                    files.insert(format!("{to}{}", &path[from.len()..]), file);
                }
            }
        }
        6 => {
            let from = &known[random.below(known.len())];
            let file = files[from].clone();
            files.insert(named(random), file);
        }
        7 => {
            let path = &known[random.below(known.len())];
            let mode = ["100644", "100755", "120000"][random.below(3)];
            if let Some(file) = files.get_mut(path).filter(|f| f.0 != "160000") {
                file.0 = mode;
            }
        }
        8 => {
            let id = format!("{:040x}", 0xabcd + random.below(3));
            files.insert(named(random), ("160000", id));
        }
        _ => {
            let path = &known[random.below(known.len())];
            let text = writing.edited(random);
            if let Some(file) = files.get_mut(path) {
                *file = (if file.0 == "160000" { "100644" } else { file.0 }, text);
            }
        }
    }
}

/// A repository with a made-up history of so many commits, the same for the same seed: files written, moved, copied, dropped, made links, folders and submodules, several first commits, merges of two and more, and merges of those.
pub(crate) fn history(seed: u64, commits: usize) -> tempfile::TempDir {
    let mut random = Random::new(seed);
    let mut writing = Writing {
        out: Vec::new(),
        marks: 0,
        texts: Vec::new(),
    };
    let mut made: Vec<(usize, Files)> = Vec::new();
    for n in 0..commits {
        let near = |random: &mut Random| n - 1 - random.below(n.min(6));
        let last = n + 1 == commits;
        let parents: Vec<usize> = match random.below(24) {
            _ if n == 0 => Vec::new(),
            0 if !last => Vec::new(),
            1 => (0..3 + random.below(4))
                .map(|_| near(&mut random))
                .collect(),
            2..=7 => vec![near(&mut random), near(&mut random)],
            _ => vec![near(&mut random)],
        };
        let mut unique: Vec<usize> = Vec::new();
        for p in parents {
            if !unique.contains(&p) {
                unique.push(p);
            }
        }
        let mut files: Files = Files::new();
        for (path, file) in unique.iter().flat_map(|&p| made[p].1.clone()) {
            if unique.len() == 1 || !random.one_in(9) {
                files.insert(path, file);
            }
        }
        let changes = match random.below(12) {
            0 => 0,
            1 => 25,
            _ if unique.is_empty() => 12,
            _ if unique.len() > 1 => random.below(2),
            _ => 1 + random.below(3),
        };
        for _ in 0..changes {
            change(&mut files, &mut writing, &mut random);
        }
        if random.one_in(60) {
            files.clear();
        }

        writing.marks += 1;
        let mark = writing.marks;
        let time = 1_704_067_200 + n as i64 * 600 - random.below(3000) as i64;
        writing.line(&format!("commit refs/made/{n}"));
        writing.line(&format!("mark :{mark}"));
        for (role, zone) in [("author", "+0530"), ("committer", "-0800")] {
            let person = PEOPLE[random.below(PEOPLE.len())];
            writing.out.extend_from_slice(role.as_bytes());
            writing.out.push(b' ');
            writing.out.extend_from_slice(person);
            let written = time - (random.below(2) * 90_000) as i64;
            let when = if role == "author" { written } else { time };
            writing.line(&format!(" {when} {zone}"));
        }
        writing.data(MESSAGES[random.below(MESSAGES.len())]);
        for (i, &p) in unique.iter().enumerate() {
            let word = if i == 0 { "from" } else { "merge" };
            let parent = made[p].0;
            writing.line(&format!("{word} :{parent}"));
        }
        writing.line("deleteall");
        for (path, (mode, id)) in &files {
            writing.line(&format!("M {mode} {id} {path}"));
        }
        writing.line("");
        made.push((mark, files));
    }
    let head = made.last().expect("a commit").0;
    for (name, mark) in [("heads/main", head), ("tags/v1.0", made[commits / 2].0)] {
        writing.line(&format!("reset refs/{name}"));
        writing.line(&format!("from :{mark}"));
        writing.line("");
    }
    for n in 0..3 {
        let mark = made[random.below(commits)].0;
        writing.line(&format!("reset refs/remotes/origin/{n}"));
        writing.line(&format!("from :{mark}"));
        writing.line("");
    }

    let dir = tempfile::tempdir().expect("a folder");
    git(dir.path(), &["init", "-q"]);
    git(dir.path(), &["symbolic-ref", "HEAD", "refs/heads/main"]);
    fed(
        dir.path(),
        &[
            "-c",
            "fastimport.unpackLimit=1",
            "fast-import",
            "--quiet",
            "--force",
        ],
        writing.out,
    );
    dir
}
