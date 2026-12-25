use std::sync::LazyLock;

use crate::names::Names;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Role {
    Code,
    Dependencies,
    Test,
    Docs,
    Ci,
}

impl Role {
    pub const EVERY: [Role; 5] = [
        Role::Code,
        Role::Test,
        Role::Docs,
        Role::Ci,
        Role::Dependencies,
    ];

    /// The Role as answers write it: `code`, `test`, `docs`, `ci` or `dependencies`.
    pub fn word(self) -> &'static str {
        match self {
            Role::Code => "code",
            Role::Test => "test",
            Role::Docs => "docs",
            Role::Ci => "ci",
            Role::Dependencies => "dependencies",
        }
    }

    /// The Role a word names, as `word` writes it, in any case.
    pub fn of_word(word: &str) -> Option<Role> {
        Role::EVERY
            .into_iter()
            .find(|r| r.word().eq_ignore_ascii_case(word.trim()))
    }
}

static DEPENDENCY_FILES: LazyLock<Names> = LazyLock::new(|| {
    Names::of([
        "package.json",
        "package-lock.json",
        "npm-shrinkwrap.json",
        "yarn.lock",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "bun.lock",
        "bun.lockb",
        "deno.lock",
        "cargo.toml",
        "cargo.lock",
        "go.mod",
        "go.sum",
        "go.work",
        "go.work.sum",
        "gemfile",
        "gemfile.lock",
        "pyproject.toml",
        "poetry.lock",
        "pipfile",
        "pipfile.lock",
        "uv.lock",
        "requirements.txt",
        "composer.json",
        "composer.lock",
        "pom.xml",
        "build.gradle",
        "build.gradle.kts",
        "gradle.lockfile",
        "mix.exs",
        "mix.lock",
        "pubspec.yaml",
        "pubspec.lock",
        "package.swift",
        "package.resolved",
        "podfile",
        "podfile.lock",
        "flake.lock",
    ])
});

/// Whether a tag names a version release: a number with a dot after an optional `v`, and no pre-release word (rc, alpha, beta, pre, dev, nightly).
pub fn is_release(name: &str) -> bool {
    let bare = name.strip_prefix(['v', 'V']).unwrap_or(name);
    let lower = bare.to_ascii_lowercase();
    bare.starts_with(|c: char| c.is_ascii_digit())
        && bare.contains('.')
        && !["rc", "alpha", "beta", "pre", "dev", "nightly"]
            .iter()
            .any(|w| lower.contains(w))
}

static CI_FILES: LazyLock<Names> = LazyLock::new(|| {
    Names::of([
        ".gitlab-ci.yml",
        ".travis.yml",
        "azure-pipelines.yml",
        "jenkinsfile",
    ])
});

static TEST_FOLDERS: LazyLock<Names> = LazyLock::new(|| {
    Names::of([
        "test",
        "tests",
        "__tests__",
        "spec",
        "specs",
        "e2e",
        "testdata",
        "fixtures",
        "__fixtures__",
        "__snapshots__",
        "__mocks__",
    ])
});

static DOCS_FOLDERS: LazyLock<Names> =
    LazyLock::new(|| Names::of(["docs", "doc", "documentation"]));

const TEST_MARKS: [&str; 7] = [
    ".test", ".spec", "_test", "-test", "_spec", "-spec", ".expect",
];

/// What the folders around a file say of its Role.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Within(u8);

impl Within {
    const TOP: u8 = 1;
    const GITHUB: u8 = 1 << 1;
    const CI: u8 = 1 << 2;
    const TEST: u8 = 1 << 3;
    const DOCS: u8 = 1 << 4;

    pub const ROOT: Within = Within(Within::TOP);

    /// What those folders say with one more inside them, by its name without a slash.
    pub fn enter(self, name: &[u8]) -> Within {
        let is = |b: &str| name.eq_ignore_ascii_case(b.as_bytes());
        let mut out = self.0 & (Within::CI | Within::TEST | Within::DOCS);
        if self.says(Within::TOP) && is(".github") {
            out |= Within::GITHUB;
        }
        if self.says(Within::TOP) && (is(".circleci") || is(".buildkite"))
            || self.says(Within::GITHUB) && is("workflows")
        {
            out |= Within::CI;
        }
        if TEST_FOLDERS.has(name) {
            out |= Within::TEST;
        }
        if DOCS_FOLDERS.has(name) {
            out |= Within::DOCS;
        }
        Within(out)
    }

    fn says(self, what: u8) -> bool {
        self.0 & what != 0
    }
}

fn is(a: &[u8], b: &str) -> bool {
    a.eq_ignore_ascii_case(b.as_bytes())
}

fn starts(a: &[u8], b: &str) -> bool {
    a.get(..b.len()).is_some_and(|head| is(head, b))
}

fn ends(a: &[u8], b: &str) -> bool {
    let from = a.len().checked_sub(b.len());
    from.and_then(|at| a.get(at..))
        .is_some_and(|tail| is(tail, b))
}

fn is_marked_a_test(name: &[u8]) -> bool {
    let dots = name.iter().enumerate().filter(|(_, &b)| b == b'.');
    dots.filter_map(|(at, _)| name.get(..at))
        .filter(|before| matches!(before.last(), Some(b't' | b'T' | b'c' | b'C')))
        .any(|before| TEST_MARKS.iter().any(|mark| ends(before, mark)))
}

/// A file's Role by its own name and what the folders around it say.
pub fn role_in(within: Within, name: &[u8]) -> Role {
    if DEPENDENCY_FILES.has(name) || starts(name, "requirements") && ends(name, ".txt") {
        return Role::Dependencies;
    }
    if within.says(Within::CI) || CI_FILES.has(name) {
        return Role::Ci;
    }
    if within.says(Within::TEST)
        || is_marked_a_test(name)
        || ends(name, ".snap")
        || starts(name, "test_")
    {
        return Role::Test;
    }
    if within.says(Within::DOCS)
        || [".md", ".mdx", ".rst", ".adoc", ".txt"]
            .iter()
            .any(|e| ends(name, e))
    {
        return Role::Docs;
    }
    Role::Code
}

/// A file's Role by its path.
pub fn role_of(path: &[u8]) -> Role {
    let mut within = Within::ROOT;
    let mut name = path;
    while let Some(slash) = name.iter().position(|&b| b == b'/') {
        within = within.enter(name.get(..slash).unwrap_or_default());
        name = name.get(slash + 1..).unwrap_or_default();
    }
    role_in(within, name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tests_fixtures_and_snapshots_are_tests() {
        for path in [
            "compiler/packages/babel-plugin-react-compiler/src/__tests__/fixtures/compiler/a/b.expect.md",
            "lib/out/case.expect.md",
            "packages/react-dom/src/__tests__/ReactDOMFizzServer-test.js",
            "src/ReactDOMFizzServer-test.js",
            "src/app-spec.ts",
            "lib/parser_spec.rb",
            "src/__snapshots__/a.ts.snap",
            "src/a.snap",
            "fixtures/devtools/regression/14.9.html",
            "src/__fixtures__/input.js",
            "src/__mocks__/fs.js",
            "pkg/testdata/case.go",
            "spec/models/user.rb",
        ] {
            assert_eq!(role_of(path.as_bytes()), Role::Test, "{path}");
        }
    }

    #[test]
    fn other_files_keep_their_roles() {
        let cases = [
            ("src/latest.js", Role::Code),
            ("src/contest.rs", Role::Code),
            ("src/expect.ts", Role::Code),
            (".github/workflows/CICD.yml", Role::Ci),
            ("README.md", Role::Docs),
            ("package.json", Role::Dependencies),
        ];
        for (path, role) in cases {
            assert_eq!(role_of(path.as_bytes()), role, "{path}");
        }
    }

    #[test]
    fn a_mark_in_a_name_is_found_wherever_a_plain_search_finds_it() {
        const MARKS: [&str; 7] = [
            ".test.", ".spec.", "_test.", "-test.", "-spec.", "_spec.", ".expect.",
        ];
        const PIECES: [&str; 12] = [
            "a", ".", "_", "-", "test", "Spec", "expect", "tes", "t", "..", ".rs", "latest",
        ];
        for n in 0..PIECES.len().pow(4) {
            let mut at = n;
            let mut name = String::from("x");
            for _ in 0..4 {
                name.push_str(PIECES.get(at % PIECES.len()).unwrap_or(&""));
                at /= PIECES.len();
            }
            let lower = name.to_ascii_lowercase();
            let marked = MARKS.iter().any(|m| lower.contains(m));
            assert_eq!(role_of(name.as_bytes()) == Role::Test, marked, "{name}");
        }
    }

    #[test]
    fn roles_read_back_from_their_words() {
        for r in Role::EVERY {
            assert_eq!(Role::of_word(r.word()), Some(r));
        }
        assert_eq!(Role::of_word(" Test "), Some(Role::Test));
        assert_eq!(Role::of_word("tests"), None);
    }
}
