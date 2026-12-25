use serde::{Deserialize, Serialize};

use crate::roles::Role;
use crate::{CommitKind, CommitMeta};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KindBy {
    Prefix,
    Word,
    Files,
    Unclassified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reading<'s> {
    pub kind: Option<CommitKind>,
    pub by: KindBy,
    pub scope: Option<&'s str>,
    pub rest: &'s str,
}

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

/// The Commit Kind the first word of a subject (its scope taken off) says, as in "Fix …", "Add …", "Bump … to 1.2", or None.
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
        | "corrects" | "resolve" | "resolves" | "resolved" | "repair" | "prevent" | "prevents"
        | "avoid" | "avoids" | "handle" | "handles" | "ensure" | "ensures" | "don't" | "dont"
        | "guard" | "workaround" | "stop" | "stops" | "preserve" | "preserves" | "restore"
        | "restores" | "keep" | "keeps" => CommitKind::Fix,
        "add" | "adds" | "added" | "adding" | "implement" | "implements" | "implemented"
        | "support" | "supports" | "introduce" | "introduces" | "introduced" | "allow"
        | "allows" | "enable" | "enables" | "new" | "create" | "creates" | "expose" | "exposes"
        | "provide" | "provides" => CommitKind::Feature,
        "remove" | "removes" | "removed" | "removing" | "delete" | "deletes" | "deleted"
        | "drop" | "drops" | "dropped" | "clean" | "cleans" | "cleanup" | "rename" | "renames"
        | "renamed" | "move" | "moves" | "moved" | "refactor" | "refactors" | "refactored"
        | "refactoring" | "simplify" | "simplifies" | "simplified" | "extract" | "extracts"
        | "inline" | "inlines" | "restructure" | "reorganize" | "reorganise" | "replace"
        | "replaces" | "migrate" | "migrates" | "convert" | "converts" | "rm" | "deduplicate"
        | "dedupe" | "consolidate" | "unify" | "split" | "tidy" | "port" | "ports" => {
            CommitKind::Refactor
        }
        "bump" | "bumps" | "bumped" | "upgrade" | "upgrades" | "upgraded" | "pin" | "pins" => {
            CommitKind::Build
        }
        "update" | "updates" | "updated" if says_new_version(after) => CommitKind::Build,
        "doc" | "docs" | "readme" | "typo" | "typos" | "document" | "documents" | "documented"
        | "documentation" => CommitKind::Docs,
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
        && head
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | '+' | ',' | '*'))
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

/// Whether a subject is git's or a merge bot's for a merge ("Merge pull request …", "Merge tag …", "Rollup merge of …").
pub fn is_merge_subject(subject: &str) -> bool {
    MERGES.iter().any(|m| subject.starts_with(m))
}

/// What a commit subject says about its Commit Kind and scope, first match wins: a conventional prefix (`fix(parser):`), `Revert "…"`, then a leading scope (`[DevTools]`, `mm/slab:`) is taken off and kept and the first word of what is left (Fix, Add, Remove, Bump…) names the kind. A merge's subject says nothing.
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

/// A commit's scope as it is counted and searched: the conventional scope or leading scope of its subject, lowercased.
pub fn scope_of(subject: &str) -> Option<String> {
    read_subject(subject).scope.map(str::to_lowercase)
}

/// The scope `read_subject` finds in a subject, as it is written there, without reading its Commit Kind.
pub fn scope_in(subject: &str) -> Option<&str> {
    let subject = subject.trim();
    if let Some(r) = conventional(subject) {
        return r.scope;
    }
    let reverts = subject.starts_with("Revert \"") || subject.starts_with("Revert '");
    if reverts || is_merge_subject(subject) {
        return None;
    }
    scoped(subject).0
}

/// The Commit Kind the Roles of a commit's files say: only tests is test, only docs is docs, only CI or dependency files is build; None when they say nothing or there are none.
pub fn kind_of_roles(roles: impl IntoIterator<Item = Role>) -> Option<CommitKind> {
    let (mut any, mut tests, mut docs, mut build) = (false, true, true, true);
    for r in roles {
        any = true;
        tests &= r == Role::Test;
        docs &= r == Role::Docs;
        build &= matches!(r, Role::Ci | Role::Dependencies);
    }
    match (any, tests, docs, build) {
        (false, ..) => None,
        (_, true, _, _) => Some(CommitKind::Test),
        (_, _, true, _) => Some(CommitKind::Docs),
        (_, _, _, true) => Some(CommitKind::Build),
        _ => None,
    }
}

/// A commit's Commit Kind from its subject and, when the subject says nothing and it is not a merge, from the Roles of its files, with which step decided it.
pub fn classify(
    subject: &str,
    merge: bool,
    roles: impl IntoIterator<Item = Role>,
) -> (CommitKind, KindBy) {
    if merge {
        return (CommitKind::Other, KindBy::Unclassified);
    }
    let read = read_subject(subject);
    if let Some(kind) = read.kind {
        return (kind, read.by);
    }
    match kind_of_roles(roles) {
        Some(kind) => (kind, KindBy::Files),
        None => (CommitKind::Other, KindBy::Unclassified),
    }
}

/// Which step gave a stored commit its Commit Kind, worked out again from its subject: the prefix or the first word when the subject says the kind it has, the files when it has a kind its subject does not say, else unclassified.
pub fn kind_by(commit: &CommitMeta, subject: &str) -> KindBy {
    if commit.is_merge() {
        return KindBy::Unclassified;
    }
    read_subject(subject).gave(commit.kind)
}

impl Reading<'_> {
    /// Which step gave a commit that is not a merge the Commit Kind it is stored with, its subject read like this.
    pub fn gave(&self, kind: CommitKind) -> KindBy {
        match self.kind {
            _ if kind == CommitKind::Other => KindBy::Unclassified,
            Some(k) if k == kind => self.by,
            Some(_) => KindBy::Prefix,
            None => KindBy::Files,
        }
    }
}

/// Whether a subject announces a breaking change: a conventional prefix marked with `!` (`feat!:`, `fix(api)!:`), or the word `BREAKING` in capitals.
pub fn is_breaking(subject: &str) -> bool {
    let subject = subject.trim();
    shouts(subject)
        || subject.as_bytes().contains(&b'!')
            && subject
                .split_once(": ")
                .is_some_and(|(head, _)| head.ends_with('!') && conventional(subject).is_some())
}

fn shouts(text: &str) -> bool {
    const WORD: &str = "BREAKING";
    let mut one_in_each = text.bytes().skip(WORD.len() - 1).step_by(WORD.len());
    one_in_each.any(|b| WORD.as_bytes().contains(&b)) && text.contains(WORD)
}

/// The subject a revert's subject names (`Revert "Add a cache"` reverts `Add a cache`); None for a subject that is not git's revert subject.
pub fn reverted_subject(subject: &str) -> Option<&str> {
    let subject = subject.trim();
    let rest = subject.strip_prefix("Revert ")?;
    let quote = rest.chars().next().filter(|c| *c == '"' || *c == '\'')?;
    let inner = rest.get(1..)?;
    let end = inner.rfind(quote)?;
    inner.get(..end).filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scope_read_alone_is_the_one_the_whole_reading_finds() {
        for subject in [
            "feat(Parser)!: a",
            "fix[ui]: b",
            "[DevTools] Fix c",
            "drm/i915: gem: Fix d",
            "Fix: e",
            "note: f",
            "Merge branch 'x': y",
            "Revert \"mm: g\"",
            "  net: ipv4: h  ",
            "Deduplicate: i",
            "a-word-longer-than-any-kind: j",
            "",
        ] {
            assert_eq!(scope_in(subject), read_subject(subject).scope, "{subject}");
        }
    }

    #[test]
    fn breaking_changes_and_reverts_are_read_from_subjects() {
        assert!(is_breaking("feat!: drop the old API"));
        assert!(is_breaking("fix(api)!: rename a field"));
        assert!(is_breaking("[Fiber] BREAKING: remove legacy mode"));
        assert!(!is_breaking("feat: a thing!"));
        assert!(!is_breaking("Wow!: not a prefix"));
        assert!(!is_breaking("Breaking news"));
        for at in 0..20 {
            let (before, after) = ("é ".repeat(at), "x".repeat(20 - at));
            assert!(is_breaking(&format!("{before}BREAKING{after}")), "{at}");
            assert!(!is_breaking(&format!("{before}BREAK{after}")), "{at}");
        }
        assert_eq!(
            reverted_subject("Revert \"Add a cache\""),
            Some("Add a cache")
        );
        assert_eq!(
            reverted_subject("Revert \"Revert \"Add a cache\"\""),
            Some("Revert \"Add a cache\"")
        );
        assert_eq!(reverted_subject("Revert 'x' (#12)"), Some("x"));
        assert_eq!(reverted_subject("Revert the cache"), None);
    }
    use CommitKind::*;

    fn read(subject: &str) -> (Option<CommitKind>, KindBy, Option<&str>) {
        let r = read_subject(subject);
        (r.kind, r.by, r.scope)
    }

    #[test]
    fn conventional_prefixes_read_as_before() {
        assert_eq!(read("feat: a"), (Some(Feature), KindBy::Prefix, None));
        assert_eq!(
            read("fix(parser): b"),
            (Some(Fix), KindBy::Prefix, Some("parser"))
        );
        assert_eq!(read("feat!: c"), (Some(Feature), KindBy::Prefix, None));
        assert_eq!(
            read("refactor(core)!: d"),
            (Some(Refactor), KindBy::Prefix, Some("core"))
        );
        assert_eq!(read("Docs: e"), (Some(Docs), KindBy::Prefix, None));
        assert_eq!(
            read("chore(deps): bump x"),
            (Some(Chore), KindBy::Prefix, Some("deps"))
        );
        assert_eq!(read("ci: f").0, Some(Build));
        assert_eq!(read("perf: g").0, Some(Performance));
        assert_eq!(read("style: h").0, Some(Style));
        assert_eq!(read("test: i").0, Some(Test));
        assert_eq!(read("fix(): j"), (Some(Fix), KindBy::Prefix, None));
    }

    #[test]
    fn react_subjects_lose_their_bracketed_scope() {
        assert_eq!(
            read("[DevTools] Fix crash when inspecting a Suspense boundary"),
            (Some(Fix), KindBy::Word, Some("DevTools"))
        );
        assert_eq!(
            read("[compiler] Add support for hoisted functions"),
            (Some(Feature), KindBy::Word, Some("compiler"))
        );
        assert_eq!(
            read("[Flight] Remove unused export"),
            (Some(Refactor), KindBy::Word, Some("Flight"))
        );
        assert_eq!(
            read("[compiler][be] Clean up reactive scope pruning"),
            (Some(Refactor), KindBy::Word, Some("compiler"))
        );
        assert_eq!(
            read("[Fizz] Outline a Suspense Boundary if it has Suspensey CSS"),
            (None, KindBy::Unclassified, Some("Fizz"))
        );
        assert_eq!(
            read("Fix typo in error message"),
            (Some(Fix), KindBy::Word, None)
        );
        assert_eq!(read("Add `use` to the stable channel").0, Some(Feature));
        assert_eq!(
            read("Bump the npm_and_yarn group across 2 directories with 3 updates").0,
            Some(Build)
        );
        assert_eq!(
            read("Revert \"[Fiber] Yield every other frame\""),
            (Some(Revert), KindBy::Word, None)
        );
        assert_eq!(
            read("[eslint-plugin-react-hooks] Update docs").2,
            Some("eslint-plugin-react-hooks")
        );
    }

    #[test]
    fn linux_subjects_lose_their_subsystem() {
        assert_eq!(
            read("mm/slab: fix use-after-free in kmem_cache_destroy()"),
            (Some(Fix), KindBy::Word, Some("mm/slab"))
        );
        assert_eq!(
            read("net: dsa: add support for the switch"),
            (Some(Feature), KindBy::Word, Some("net"))
        );
        assert_eq!(
            read("drm/amd/display: Remove redundant check"),
            (Some(Refactor), KindBy::Word, Some("drm/amd/display"))
        );
        assert_eq!(
            read("KVM: x86/mmu: Drop the unused parameter"),
            (Some(Refactor), KindBy::Word, Some("KVM"))
        );
        assert_eq!(
            read("selftests/bpf: Add test for map iterators").2,
            Some("selftests/bpf")
        );
        assert_eq!(
            read("dt-bindings: arm: qcom: Document the board"),
            (Some(Docs), KindBy::Word, Some("dt-bindings"))
        );
        assert_eq!(read("Linux 6.12-rc3"), (None, KindBy::Unclassified, None));
        assert_eq!(
            read("Merge tag 'net-6.12-rc4' of git://git.kernel.org/pub/scm/linux/kernel/git/netdev/net"),
            (None, KindBy::Unclassified, None)
        );
        assert_eq!(read("Merge branch 'for-next' into master").0, None);
    }

    #[test]
    fn rust_and_kubernetes_subjects() {
        assert_eq!(
            read("Rollup merge of #131234 - jieyouxu:fix-thing, r=compiler-errors"),
            (None, KindBy::Unclassified, None)
        );
        assert_eq!(read("Auto merge of #130000 - bors:try, r=me").0, None);
        assert_eq!(
            read("Fix ICE when a closure captures a moved value"),
            (Some(Fix), KindBy::Word, None)
        );
        assert_eq!(
            read("kubeadm: fix the upgrade preflight check"),
            (Some(Fix), KindBy::Word, Some("kubeadm"))
        );
        assert_eq!(
            read("[sig-node] Remove the deprecated flag"),
            (Some(Refactor), KindBy::Word, Some("sig-node"))
        );
        assert_eq!(
            read("Update golang.org/x/net to v0.33.0"),
            (Some(Build), KindBy::Word, None)
        );
        assert_eq!(
            read("Update CHANGELOG/CHANGELOG-1.31.md for v1.31.2").0,
            None
        );
        assert_eq!(read("Merge pull request #128000 from x/y").0, None);
        assert_eq!(read("Speed up the scheduler queue").0, Some(Performance));
        assert_eq!(
            read("Optimize allocation in the parser").0,
            Some(Performance)
        );
    }

    #[test]
    fn sentences_do_not_become_scopes() {
        assert_eq!(
            read("Fix crash: when x is null"),
            (Some(Fix), KindBy::Word, None)
        );
        assert_eq!(
            read("Fixed: crash on start"),
            (Some(Fix), KindBy::Word, None)
        );
        assert_eq!(
            read("Update README.md: add a badge"),
            (None, KindBy::Unclassified, None)
        );
        assert_eq!(
            read("Note: the API changed"),
            (None, KindBy::Unclassified, None)
        );
        assert_eq!(read("v1.2.3: release"), (None, KindBy::Unclassified, None));
        assert_eq!(read("1.2.3: release"), (None, KindBy::Unclassified, None));
        assert_eq!(read("See https://example.com: it moved").2, None);
        assert_eq!(read("React 19: new root API").2, None);
        assert_eq!(
            read("[1/3] Add the parser"),
            (Some(Feature), KindBy::Word, None)
        );
        assert_eq!(
            read("[WIP] Add the parser"),
            (Some(Feature), KindBy::Word, None)
        );
        assert_eq!(read("[] empty"), (None, KindBy::Unclassified, None));
        assert_eq!(read("Addressed review comments").0, None);
        assert_eq!(read("Testing the waters").0, None);
        assert_eq!(read("Speed of light").0, None);
        assert_eq!(read("Improve the error message").0, None);
        assert_eq!(read("Add tests for the parser").0, Some(Test));
        assert_eq!(read("Add docs for the flags").0, Some(Docs));
        assert_eq!(read("Improve performance of diffing").0, Some(Performance));
        assert_eq!(
            read("fix[devtools]: crash on mount"),
            (Some(Fix), KindBy::Prefix, Some("devtools"))
        );
        assert_eq!(
            read("[compiler] Don't treat comparing a ref as a ref access"),
            (Some(Fix), KindBy::Word, Some("compiler"))
        );
    }

    #[test]
    fn words_are_read_in_any_case_and_long_ones_say_nothing() {
        assert_eq!(read("DOCUMENTATION for the flags").0, Some(Docs));
        assert_eq!(read("Restructure: the parser").0, Some(Refactor));
        assert_eq!(read("Fixfixfixfixfixfixfix the parser").0, None);
        assert_eq!(read("Fi\u{e9} the parser").0, None);
        assert_eq!(read("FEAT(Parser)!: b").2, Some("Parser"));
        assert_eq!(read("").0, None);
        assert_eq!(read("Add").0, Some(Feature));
    }

    #[test]
    fn the_files_decide_when_the_subject_says_nothing() {
        let k = |roles: &[Role]| classify("Tweak things", false, roles.iter().copied());
        assert_eq!(k(&[Role::Test, Role::Test]), (Test, KindBy::Files));
        assert_eq!(k(&[Role::Docs]), (Docs, KindBy::Files));
        assert_eq!(k(&[Role::Ci, Role::Dependencies]), (Build, KindBy::Files));
        assert_eq!(k(&[Role::Code, Role::Test]), (Other, KindBy::Unclassified));
        assert_eq!(k(&[]), (Other, KindBy::Unclassified));
        assert_eq!(
            classify("fix: x", false, [Role::Test]),
            (Fix, KindBy::Prefix)
        );
        assert_eq!(
            classify("Merge branch 'a'", true, [Role::Test]),
            (Other, KindBy::Unclassified)
        );
    }
}
