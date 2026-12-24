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

const DEPENDENCY_FILES: &[&str] = &[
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
];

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

pub fn role_of(path: &[u8]) -> Role {
    let (dirs, name) = match path.iter().rposition(|&b| b == b'/') {
        Some(i) => (
            path.get(..i).unwrap_or_default(),
            path.get(i + 1..).unwrap_or_default(),
        ),
        None => (&[][..], path),
    };
    let is = |a: &[u8], b: &str| a.eq_ignore_ascii_case(b.as_bytes());
    let starts =
        |a: &[u8], b: &str| a.len() >= b.len() && is(a.get(..b.len()).unwrap_or_default(), b);
    let ends = |a: &[u8], b: &str| {
        a.len() >= b.len() && is(a.get(a.len() - b.len()..).unwrap_or_default(), b)
    };
    let marked = |a: &[u8]| {
        a.iter().enumerate().any(|(i, b)| {
            let rest = a.get(i + 1..).unwrap_or_default();
            match b {
                b'.' if starts(rest, "expect.") => true,
                b'.' | b'_' | b'-' => starts(rest, "test.") || starts(rest, "spec."),
                _ => false,
            }
        })
    };
    if DEPENDENCY_FILES.iter().any(|f| is(name, f))
        || starts(name, "requirements") && ends(name, ".txt")
    {
        return Role::Dependencies;
    }
    let in_dir = |names: &[&str]| {
        dirs.split(|&b| b == b'/')
            .any(|d| names.iter().any(|n| is(d, n)))
    };
    if starts(path, ".github/workflows/")
        || starts(path, ".circleci/")
        || starts(path, ".buildkite/")
        || [
            ".gitlab-ci.yml",
            ".travis.yml",
            "azure-pipelines.yml",
            "jenkinsfile",
        ]
        .iter()
        .any(|f| is(name, f))
    {
        return Role::Ci;
    }
    if in_dir(&[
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
    ]) || marked(name)
        || ends(name, ".snap")
        || starts(name, "test_")
    {
        return Role::Test;
    }
    if in_dir(&["docs", "doc", "documentation"])
        || [".md", ".mdx", ".rst", ".adoc", ".txt"]
            .iter()
            .any(|e| ends(name, e))
    {
        return Role::Docs;
    }
    Role::Code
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
