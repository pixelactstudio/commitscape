#![allow(clippy::indexing_slicing)]

use std::fmt::Write;

use commitscape_core::{is_breaking, is_merge_subject, read_subject, scope_in, word_kind};

mod plain {
    use commitscape_core::{CommitKind, KindBy, Reading};

    const SCOPE_MAX: usize = 40;

    const NOT_SCOPES: &[&str] = &[
        "note",
        "notes",
        "nb",
        "important",
        "wip",
        "todo",
        "fixme",
        "warning",
        "hack",
        "ps",
        "re",
        "fwd",
        "attention",
        "question",
        "idea",
        "summary",
        "update",
        "updated",
        "this",
        "that",
        "it",
        "skip ci",
        "ci skip",
        "draft",
    ];

    const MERGES: &[&str] = &[
        "Merge pull request ",
        "Merge branch ",
        "Merge tag ",
        "Merge tags ",
        "Merge remote-tracking branch ",
        "Merge remote branch ",
        "Merge commit ",
        "Merge git://",
        "Merge https://",
        "Merged ",
        "Rollup merge of ",
        "Auto merge of ",
    ];

    const WORD_MAX: usize = 16;

    struct Word {
        bytes: [u8; WORD_MAX],
        len: usize,
    }

    impl Word {
        fn of(text: &str) -> Word {
            let mut bytes = [0; WORD_MAX];
            let len = match bytes.get_mut(..text.len()) {
                Some(kept) => {
                    kept.copy_from_slice(text.as_bytes());
                    kept.make_ascii_lowercase();
                    text.len()
                }
                None => 0,
            };
            Word { bytes, len }
        }

        fn as_str(&self) -> &str {
            self.bytes
                .get(..self.len)
                .and_then(|b| std::str::from_utf8(b).ok())
                .unwrap_or_default()
        }
    }

    fn conventional_kind(word: &str) -> Option<CommitKind> {
        Some(match Word::of(word).as_str() {
            "feat" | "feature" => CommitKind::Feature,
            "fix" | "bugfix" | "hotfix" => CommitKind::Fix,
            "docs" | "doc" => CommitKind::Docs,
            "refactor" => CommitKind::Refactor,
            "test" | "tests" => CommitKind::Test,
            "perf" => CommitKind::Performance,
            "style" => CommitKind::Style,
            "build" | "ci" | "deps" => CommitKind::Build,
            "chore" => CommitKind::Chore,
            "revert" => CommitKind::Revert,
            _ => return None,
        })
    }

    fn conventional(subject: &str) -> Option<Reading<'_>> {
        let (head, rest) = subject.split_once(": ")?;
        let head = head.strip_suffix('!').unwrap_or(head);
        let (word, scope) = match head.split_once(['(', '[']) {
            Some((word, scope)) => (
                word,
                Some(
                    scope
                        .strip_suffix(')')
                        .or_else(|| scope.strip_suffix(']'))?,
                ),
            ),
            None => (head, None),
        };
        if word.is_empty() || !word.chars().all(|c| c.is_ascii_alphabetic()) {
            return None;
        }
        let kind = conventional_kind(word)?;
        Some(Reading {
            kind: Some(kind),
            by: KindBy::Prefix,
            scope: scope.map(str::trim).filter(|s| !s.is_empty()),
            rest: rest.trim_start(),
        })
    }

    fn first_word(text: &str) -> (Word, &str) {
        let text = text.trim_start();
        let end = text.find(char::is_whitespace).unwrap_or(text.len());
        let (word, after) = text.split_at(end);
        let word = Word::of(word.trim_end_matches([':', ',', '.', ';', '!']));
        (word, after.trim_start())
    }

    fn says_new_version(text: &str) -> bool {
        let lower = text.to_ascii_lowercase();
        lower.match_indices(" to ").any(|(at, m)| {
            let after = lower.get(at + m.len()..).unwrap_or_default();
            let after = after.strip_prefix('v').unwrap_or(after);
            after.starts_with(|c: char| c.is_ascii_digit())
        })
    }
    pub fn word_kind(text: &str) -> Option<CommitKind> {
        let (word, after) = first_word(text);
        let next = first_word(after).0;
        let adding = matches!(word.as_str(), "add" | "adds" | "added" | "adding" | "more");
        Some(match word.as_str() {
            _ if adding && matches!(next.as_str(), "test" | "tests" | "testing" | "unit") => {
                CommitKind::Test
            }
            _ if adding && matches!(next.as_str(), "doc" | "docs" | "documentation") => {
                CommitKind::Docs
            }
            "fix" | "fixes" | "fixed" | "fixing" | "bugfix" | "bugfixes" | "hotfix" | "correct"
            | "corrects" | "resolve" | "resolves" | "resolved" | "repair" | "prevent"
            | "prevents" | "avoid" | "avoids" | "handle" | "handles" | "ensure" | "ensures"
            | "don't" | "dont" | "guard" | "workaround" | "stop" | "stops" | "preserve"
            | "preserves" | "restore" | "restores" | "keep" | "keeps" => CommitKind::Fix,
            "add" | "adds" | "added" | "adding" | "implement" | "implements" | "implemented"
            | "support" | "supports" | "introduce" | "introduces" | "introduced" | "allow"
            | "allows" | "enable" | "enables" | "new" | "create" | "creates" | "expose"
            | "exposes" | "provide" | "provides" => CommitKind::Feature,
            "remove" | "removes" | "removed" | "removing" | "delete" | "deletes" | "deleted"
            | "drop" | "drops" | "dropped" | "clean" | "cleans" | "cleanup" | "rename"
            | "renames" | "renamed" | "move" | "moves" | "moved" | "refactor" | "refactors"
            | "refactored" | "refactoring" | "simplify" | "simplifies" | "simplified"
            | "extract" | "extracts" | "inline" | "inlines" | "restructure" | "reorganize"
            | "reorganise" | "replace" | "replaces" | "migrate" | "migrates" | "convert"
            | "converts" | "rm" | "deduplicate" | "dedupe" | "consolidate" | "unify" | "split"
            | "tidy" | "port" | "ports" => CommitKind::Refactor,
            "bump" | "bumps" | "bumped" | "upgrade" | "upgrades" | "upgraded" | "pin" | "pins" => {
                CommitKind::Build
            }
            "update" | "updates" | "updated" if says_new_version(after) => CommitKind::Build,
            "doc" | "docs" | "readme" | "typo" | "typos" | "document" | "documents"
            | "documented" | "documentation" => CommitKind::Docs,
            "test" | "tests" => CommitKind::Test,
            "perf" | "optimize" | "optimizes" | "optimise" | "optimises" | "optimized"
            | "optimised" | "faster" => CommitKind::Performance,
            "speed" | "speeds" if next.as_str() == "up" => CommitKind::Performance,
            "improve" | "improves" if matches!(next.as_str(), "perf" | "performance" | "speed") => {
                CommitKind::Performance
            }
            "revert" | "reverts" | "reverted" => CommitKind::Revert,
            _ => return None,
        })
    }

    fn is_word(text: &str) -> bool {
        word_kind(text).is_some()
    }

    fn named(text: &str) -> bool {
        text.chars().any(|c| c.is_alphabetic())
            && !NOT_SCOPES.iter().any(|n| text.eq_ignore_ascii_case(n))
    }

    fn bracketed(text: &str) -> Option<(&str, &str)> {
        let inner = text.strip_prefix('[')?;
        let end = inner.find(']')?;
        let (scope, rest) = inner.split_at(end);
        let scope = scope.trim();
        let rest = rest.get(1..).unwrap_or_default().trim_start();
        let fits = !scope.is_empty()
            && scope.len() <= SCOPE_MAX
            && !scope.contains('[')
            && scope.matches(' ').count() <= 2
            && !rest.is_empty();
        fits.then_some((scope, rest))
    }

    fn token(head: &str) -> bool {
        let version = head
            .strip_prefix(['v', 'V'])
            .is_some_and(|v| v.starts_with(|c: char| c.is_ascii_digit()));
        !head.is_empty()
            && head.len() <= SCOPE_MAX
            && head.starts_with(|c: char| c.is_alphanumeric() || c == '.' || c == '_')
            && head.chars().all(|c| {
                c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | '+' | ',' | '*')
            })
            && head.chars().any(|c| c.is_alphabetic())
            && !version
            && !head.ends_with('/')
    }

    fn colon(text: &str) -> Option<(&str, &str)> {
        let (head, rest) = text.split_once(": ")?;
        let rest = rest.trim_start();
        (token(head) && !rest.is_empty() && !is_word(head)).then_some((head, rest))
    }

    fn scoped(subject: &str) -> (Option<&str>, &str) {
        let mut scope = None;
        let mut rest = subject;
        loop {
            let next = bracketed(rest).or_else(|| colon(rest));
            let Some((found, after)) = next else {
                break;
            };
            if scope.is_none() && named(found) {
                scope = Some(found);
            }
            rest = after;
        }
        (scope, rest)
    }
    pub fn is_merge_subject(subject: &str) -> bool {
        MERGES.iter().any(|m| subject.starts_with(m))
    }
    pub fn read_subject(subject: &str) -> Reading<'_> {
        let subject = subject.trim();
        if let Some(r) = conventional(subject) {
            return r;
        }
        let nothing = Reading {
            kind: None,
            by: KindBy::Unclassified,
            scope: None,
            rest: subject,
        };
        if is_merge_subject(subject) {
            return nothing;
        }
        if subject.starts_with("Revert \"") || subject.starts_with("Revert '") {
            return Reading {
                kind: Some(CommitKind::Revert),
                by: KindBy::Word,
                ..nothing
            };
        }
        let (scope, rest) = scoped(subject);
        let kind = word_kind(rest);
        Reading {
            kind,
            by: if kind.is_some() {
                KindBy::Word
            } else {
                KindBy::Unclassified
            },
            scope,
            rest,
        }
    }
    pub fn is_breaking(subject: &str) -> bool {
        let subject = subject.trim();
        if subject.contains("BREAKING") {
            return true;
        }
        subject
            .split_once(": ")
            .is_some_and(|(head, _)| head.ends_with('!') && conventional(subject).is_some())
    }
}

const WORDS: &[&str] = &[
    "fix",
    "fixes",
    "fixed",
    "fixing",
    "bugfix",
    "bugfixes",
    "hotfix",
    "correct",
    "corrects",
    "resolve",
    "resolves",
    "resolved",
    "repair",
    "prevent",
    "prevents",
    "avoid",
    "avoids",
    "handle",
    "handles",
    "ensure",
    "ensures",
    "don't",
    "dont",
    "guard",
    "workaround",
    "stop",
    "stops",
    "preserve",
    "preserves",
    "restore",
    "restores",
    "keep",
    "keeps",
    "add",
    "adds",
    "added",
    "adding",
    "more",
    "implement",
    "implements",
    "implemented",
    "support",
    "supports",
    "introduce",
    "introduces",
    "introduced",
    "allow",
    "allows",
    "enable",
    "enables",
    "new",
    "create",
    "creates",
    "expose",
    "exposes",
    "provide",
    "provides",
    "remove",
    "removes",
    "removed",
    "removing",
    "delete",
    "deletes",
    "deleted",
    "drop",
    "drops",
    "dropped",
    "clean",
    "cleans",
    "cleanup",
    "rename",
    "renames",
    "renamed",
    "move",
    "moves",
    "moved",
    "refactor",
    "refactors",
    "refactored",
    "refactoring",
    "simplify",
    "simplifies",
    "simplified",
    "extract",
    "extracts",
    "inline",
    "inlines",
    "restructure",
    "reorganize",
    "reorganise",
    "replace",
    "replaces",
    "migrate",
    "migrates",
    "convert",
    "converts",
    "rm",
    "deduplicate",
    "dedupe",
    "consolidate",
    "unify",
    "split",
    "tidy",
    "port",
    "ports",
    "bump",
    "bumps",
    "bumped",
    "upgrade",
    "upgrades",
    "upgraded",
    "pin",
    "pins",
    "update",
    "updates",
    "updated",
    "doc",
    "docs",
    "readme",
    "typo",
    "typos",
    "document",
    "documents",
    "documented",
    "documentation",
    "test",
    "tests",
    "testing",
    "unit",
    "perf",
    "optimize",
    "optimizes",
    "optimise",
    "optimises",
    "optimized",
    "optimised",
    "faster",
    "speed",
    "speeds",
    "up",
    "improve",
    "improves",
    "performance",
    "revert",
    "reverts",
    "reverted",
    "feat",
    "feature",
    "style",
    "build",
    "ci",
    "deps",
    "chore",
];

const OTHERS: &[&str] = &[
    "the",
    "parser",
    "to",
    "v1.2",
    "V3",
    "1.2.3",
    "v",
    "mm/slab",
    "drm/amd/display",
    "KVM",
    "x86/mmu",
    "a/",
    "_x",
    ".x",
    "a,b",
    "a+b",
    "*.rs",
    "-x",
    "[DevTools]",
    "[a][b]",
    "[1/3]",
    "[WIP]",
    "[a b c d]",
    "[]",
    "[ ]",
    "[",
    "]",
    "(",
    ")",
    "!",
    "fix(parser)",
    "feat!",
    "fix(api)!",
    "fix[devtools]",
    "fix(a]",
    "fix()",
    "fix( )",
    "fix((x)",
    "chore(deps",
    "wip",
    "NOTE",
    "skip ci",
    "[skip ci]",
    "re",
    "BREAKING",
    "Revert \"x\"",
    "Revert 'x'",
    "Merge ",
    "Merge branch ",
    "Merge pull request ",
    "Merged ",
    "Rollup merge of ",
    "Auto merge of ",
    "Merge tag ",
    "\u{e9}t\u{e9}",
    "\u{394}",
    "\u{a0}",
    "\u{3000}",
    "fix\u{a0}",
    "fix\0",
    "\0",
    "\u{663}",
    "documentations",
    "fourteenletter",
    "fifteenlettersx",
    "sixteenlettersxx",
    "a-name-that-is-longer-than-forty-letters-can-be",
    "https://example.com",
    "",
    ":",
    ": ",
];

const JOINS: &[&str] = &[
    " ", " ", " ", " ", ": ", ": ", ": ", ":", "  ", ":  ", "\t", "", ", ", ". ", "; ", "! ",
    "!: ", " to ", " TO v", " to 1", "] ", ") ", "\u{2003}", "/", "\u{b}", "\u{c}", "\u{1c}",
    "\u{85}", ":\u{a0}", "::",
];

struct Dice(u64);

impl Dice {
    fn upto(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % sides
    }

    fn of<'t>(&mut self, all: &[&'t str]) -> &'t str {
        all[self.upto(all.len())]
    }

    fn subject(&mut self) -> String {
        let mut out = String::new();
        for _ in 0..=self.upto(6) {
            let piece = if self.upto(3) > 0 {
                self.of(WORDS)
            } else {
                self.of(OTHERS)
            };
            let piece = match self.upto(6) {
                0 => piece.to_uppercase(),
                1 | 2 => piece
                    .chars()
                    .enumerate()
                    .map(|(n, c)| if n == 0 { c.to_ascii_uppercase() } else { c })
                    .collect(),
                _ => piece.to_string(),
            };
            let _ = write!(out, "{piece}{}", self.of(JOINS));
        }
        out
    }
}

fn same(subject: &str) {
    assert_eq!(
        read_subject(subject),
        plain::read_subject(subject),
        "{subject:?}"
    );
    assert_eq!(word_kind(subject), plain::word_kind(subject), "{subject:?}");
    assert_eq!(
        is_breaking(subject),
        plain::is_breaking(subject),
        "{subject:?}"
    );
    assert_eq!(
        is_merge_subject(subject),
        plain::is_merge_subject(subject),
        "{subject:?}"
    );
    let scope = plain::read_subject(subject).scope;
    assert_eq!(scope_in(subject), scope, "{subject:?}");
}

#[test]
fn every_word_alone_and_before_every_other_says_what_it_did() {
    for first in WORDS.iter().chain(OTHERS) {
        same(first);
        for next in WORDS.iter().chain(OTHERS) {
            same(&format!("{first} {next}"));
            same(&format!("{first}: {next}"));
        }
    }
}

#[test]
fn made_up_subjects_read_as_they_did() {
    let mut dice = Dice(0x5eed_1234_9abc_def1);
    for _ in 0..60_000 {
        same(&dice.subject());
    }
}
