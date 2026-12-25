#![allow(clippy::indexing_slicing)]

use commitscape_core::role_of;

mod plain {
    use commitscape_core::Role;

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
}

const FOLDERS: [&str; 20] = [
    "",
    "src",
    ".github",
    ".GitHub",
    "workflows",
    "Workflows",
    ".circleci",
    ".Buildkite",
    "test",
    "Tests",
    "__tests__",
    "specs",
    "fixtures",
    "docs",
    "Doc",
    "documentation",
    "contest",
    "docsy",
    "\u{e9}",
    "x.test",
];

const NAMES: [&str; 32] = [
    "",
    "a.rs",
    "package.json",
    "Cargo.LOCK",
    "requirements.txt",
    "requirements-dev.TXT",
    "requirements",
    "requirements.txt.bak",
    "Jenkinsfile",
    ".gitlab-ci.yml",
    "azure-pipelines.yml",
    "a.test.ts",
    "a-Spec.js",
    "a_test.go",
    ".test.",
    "test.",
    "test.js",
    "Test_a.py",
    "latest.js",
    "a.expect.md",
    "a_expect.md",
    "a.snap",
    ".snap",
    "README.md",
    "a.MDX",
    ".md",
    "notes.txt",
    "go.mod",
    "go.work.sum",
    "\u{e9}.spec.rs",
    "workflows",
    ".github",
];

#[test]
fn a_role_read_folder_by_folder_is_the_one_the_whole_path_gives() {
    for n in 0..FOLDERS.len().pow(3) {
        let folders = [n % 20, n / 20 % 20, n / 400].map(|at| FOLDERS[at]);
        for depth in 0..=folders.len() {
            for name in NAMES.iter().skip(n % 5).step_by(5) {
                let mut path = folders
                    .map(|f| format!("{f}/"))
                    .into_iter()
                    .take(depth)
                    .collect::<String>();
                path.push_str(name);
                let own = role_of(path.as_bytes());
                assert_eq!(own, plain::role_of(path.as_bytes()), "{path}");
            }
        }
    }
    let odd = b"\xff/tests/\xfe.rs";
    assert_eq!(role_of(odd), plain::role_of(odd));
}
