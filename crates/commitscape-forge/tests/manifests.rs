#![allow(clippy::expect_used)]

use commitscape_forge::manifests::{
    is_lockfile, is_manifest, parse, pick, python_name, resolve, Declared, Ecosystem,
};

fn fixture(path: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/fixtures/manifests/{path}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("fixture")
}

fn declared(path: &str, fixture_path: &str) -> Vec<(String, String, bool)> {
    let mut found: Vec<(String, String, bool)> = parse(path, &fixture(fixture_path))
        .into_iter()
        .map(|d| (d.name, d.wanted, d.dev))
        .collect();
    found.sort();
    found
}

fn resolved(path: &str, fixture_path: &str) -> Vec<(Ecosystem, String, String)> {
    let mut found = resolve(path, &fixture(fixture_path));
    found.sort();
    found
}

fn d(name: &str, wanted: &str, dev: bool) -> (String, String, bool) {
    (name.to_string(), wanted.to_string(), dev)
}

fn r(ecosystem: Ecosystem, name: &str, version: &str) -> (Ecosystem, String, String) {
    (ecosystem, name.to_string(), version.to_string())
}

#[test]
fn manifests_and_lockfiles_are_known_by_name_outside_vendored_folders() {
    for path in [
        "package.json",
        "packages/app/package.json",
        "Cargo.toml",
        "crates/core/Cargo.toml",
        "go.mod",
        "pyproject.toml",
        "requirements.txt",
        "ci/requirements-dev.txt",
    ] {
        assert!(is_manifest(path), "{path}");
    }
    for path in [
        "node_modules/react/package.json",
        "web/node_modules/react/package.json",
        "vendor/github.com/pkg/errors/go.mod",
        "third_party/zlib/Cargo.toml",
        "package-lock.json",
        "README.md",
        "requirements.in",
    ] {
        assert!(!is_manifest(path), "{path}");
    }
    for path in [
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "Cargo.lock",
        "go.mod",
        "poetry.lock",
        "uv.lock",
    ] {
        assert!(is_lockfile(path), "{path}");
    }
    assert!(!is_lockfile("node_modules/x/yarn.lock"));
    assert!(!is_lockfile("package.json"));
    assert!(parse("README.md", b"{}").is_empty());
    assert!(resolve("package.json", b"{}").is_empty());
}

#[test]
fn a_monorepo_package_json_pair_declares_registry_packages_only() {
    assert_eq!(
        declared("package.json", "npm/package.json"),
        vec![d("typescript", "^5.6.3", true), d("vitest", "~2.1.0", true)]
    );
    assert_eq!(
        declared("packages/app/package.json", "npm/packages/app/package.json"),
        vec![
            d("@tanstack/query-core", "^5.59.0", false),
            d("@types/react", "^18.3.12", true),
            d("fsevents", "^2.3.3", false),
            d("left-pad", "1.3.0", false),
            d("lodash-es", "^4.17.21", false),
            d("react", "^18.3.1", false),
        ]
    );
    let all = parse("package.json", &fixture("npm/package.json"));
    assert!(all.iter().all(|x| x.ecosystem == Ecosystem::Npm));
    assert!(parse("package.json", b"not json").is_empty());
}

#[test]
fn package_lock_pins_the_hoisted_and_workspace_packages() {
    use Ecosystem::Npm;
    assert_eq!(
        resolved("package-lock.json", "npm/package-lock.json"),
        vec![
            r(Npm, "@tanstack/query-core", "5.59.20"),
            r(Npm, "left-pad", "1.3.0"),
            r(Npm, "react", "18.3.1"),
            r(Npm, "typescript", "5.6.3"),
            r(Npm, "vitest", "2.1.5"),
        ]
    );
}

#[test]
fn pnpm_lock_pins_each_importers_packages_without_peer_suffixes() {
    use Ecosystem::Npm;
    assert_eq!(
        resolved("pnpm-lock.yaml", "npm/pnpm-lock.yaml"),
        vec![
            r(Npm, "@tanstack/query-core", "5.59.20"),
            r(Npm, "react", "18.3.1"),
            r(Npm, "typescript", "5.6.3"),
            r(Npm, "vitest", "2.1.5"),
        ]
    );
}

#[test]
fn pnpm_lock_v5_importers_give_plain_versions() {
    let lock = b"lockfileVersion: 5.4\nimporters:\n  .:\n    specifiers:\n      react: ^18.2.0\n    dependencies:\n      react: 18.2.0_sfoxds7t5ydpegc3knd667wn6m\n";
    assert_eq!(
        resolve("pnpm-lock.yaml", lock),
        vec![r(Ecosystem::Npm, "react", "18.2.0")]
    );
}

#[test]
fn yarn_classic_lock_pins_each_entry() {
    use Ecosystem::Npm;
    assert_eq!(
        resolved("yarn.lock", "npm/yarn-classic.lock"),
        vec![
            r(Npm, "@tanstack/query-core", "5.59.20"),
            r(Npm, "left-pad", "1.3.0"),
            r(Npm, "react", "18.3.1"),
        ]
    );
}

#[test]
fn yarn_berry_lock_pins_each_entry_but_workspaces() {
    use Ecosystem::Npm;
    assert_eq!(
        resolved("web/yarn.lock", "npm/yarn-berry.lock"),
        vec![
            r(Npm, "@tanstack/query-core", "5.59.20"),
            r(Npm, "lodash", "3.10.1"),
            r(Npm, "lodash", "4.17.21"),
            r(Npm, "react", "18.3.1"),
        ]
    );
}

#[test]
fn a_cargo_workspace_declares_registry_crates_without_path_or_git_ones() {
    assert_eq!(
        declared("Cargo.toml", "cargo/Cargo.toml"),
        vec![d("anyhow", "1.0.93", false), d("serde", "1.0.215", false)]
    );
    assert_eq!(
        declared("crates/app/Cargo.toml", "cargo/crates/app/Cargo.toml"),
        vec![
            d("acme-core", "", false),
            d("cc", "1.2.1", false),
            d("insta", "1.41.1", true),
            d("itoa", "1.0.11", false),
            d("libc", "0.2.164", false),
            d("serde", "", false),
            d("serde_json", "1.0.133", false),
        ]
    );
}

#[test]
fn cargo_lock_pins_registry_crates_only() {
    use Ecosystem::Cargo;
    assert_eq!(
        resolved("Cargo.lock", "cargo/Cargo.lock"),
        vec![
            r(Cargo, "itoa", "1.0.11"),
            r(Cargo, "serde", "1.0.215"),
            r(Cargo, "syn", "1.0.109"),
            r(Cargo, "syn", "2.0.89"),
        ]
    );
}

#[test]
fn go_mod_declares_direct_requirements_that_are_not_replaced() {
    assert_eq!(
        declared("go.mod", "go/go.mod"),
        vec![
            d("github.com/golang/protobuf", "v1.5.4", false),
            d("github.com/pkg/errors", "v0.9.1", false),
            d("github.com/spf13/cobra", "v1.8.1", false),
        ]
    );
    let pinned = resolved("go.mod", "go/go.mod");
    assert_eq!(pinned.len(), 5);
    assert!(pinned.contains(&r(Ecosystem::Go, "golang.org/x/sys", "v0.27.0")));
    assert!(!pinned
        .iter()
        .any(|(_, name, _)| name == "github.com/acme/forked"));
}

#[test]
fn pyproject_in_the_pep_621_style() {
    let found = parse("pyproject.toml", &fixture("python/pyproject-pep621.toml"));
    assert!(found.iter().all(|x| x.ecosystem == Ecosystem::Python));
    assert_eq!(
        declared("pyproject.toml", "python/pyproject-pep621.toml"),
        vec![
            d("pydantic", ">=2.9,<3", false),
            d("pytest", ">=8.3", true),
            d("pyyaml", ">=6", false),
            d("requests", ">=2.32", false),
            d("ruff", "==0.8.0", true),
            d("typing-extensions", ">= 4.12", false),
        ]
    );
}

#[test]
fn pyproject_in_the_poetry_style() {
    assert_eq!(
        declared("pyproject.toml", "python/pyproject-poetry.toml"),
        vec![
            d("black", "^24.10.0", true),
            d("oauth2client", "^4.1.3", false),
            d("pytest", "^8.3.3", true),
            d("requests", "^2.32.3", false),
        ]
    );
}

#[test]
fn requirements_files_skip_options_urls_and_comments() {
    assert_eq!(
        declared("requirements-dev.txt", "python/requirements-dev.txt"),
        vec![
            d("coverage", ">= 7.6", true),
            d("flask-login", ">=0.6", true),
            d("pytest", "==8.3.3", true),
        ]
    );
    let main = parse("requirements.txt", b"Django==5.1.3\n");
    assert_eq!(
        main,
        vec![Declared {
            ecosystem: Ecosystem::Python,
            name: "django".to_string(),
            wanted: "==5.1.3".to_string(),
            dev: false,
        }]
    );
}

#[test]
fn poetry_and_uv_locks_pin_registry_packages_by_normalized_name() {
    use Ecosystem::Python;
    assert_eq!(
        resolved("poetry.lock", "python/poetry.lock"),
        vec![
            r(Python, "requests", "2.32.3"),
            r(Python, "typing-extensions", "4.12.2"),
        ]
    );
    assert_eq!(
        resolved("uv.lock", "python/uv.lock"),
        vec![
            r(Python, "pyyaml", "6.0.2"),
            r(Python, "requests", "2.32.3")
        ]
    );
}

#[test]
fn python_names_compare_as_pypi_does() {
    assert_eq!(python_name("Flask_Login"), "flask-login");
    assert_eq!(python_name("zope.interface"), "zope-interface");
    assert_eq!(python_name("a__-b"), "a-b");
}

#[test]
fn pick_chooses_the_pinned_version_that_fits_the_range() {
    let versions = ["3.10.1", "4.17.21"];
    assert_eq!(pick("^4.17.0", &versions), Some("4.17.21"));
    assert_eq!(pick("~3.10.0", &versions), Some("3.10.1"));
    assert_eq!(pick("3.10.1", &versions), Some("3.10.1"));
    assert_eq!(pick("", &versions), Some("4.17.21"));
    assert_eq!(pick("^9", &versions), Some("4.17.21"));
    assert_eq!(pick("^0.2", &["0.1.9", "0.2.4", "0.3.0"]), Some("0.2.4"));
    assert_eq!(pick("v1.5.4", &["v1.5.4"]), Some("v1.5.4"));
    assert_eq!(pick("^1", &[]), None);
}

#[test]
fn own_names_are_the_packages_a_repository_defines() {
    use commitscape_forge::manifests::own_name;
    assert_eq!(
        own_name("crates/a/Cargo.toml", b"[package]\nname = \"a\"\n"),
        Some((Ecosystem::Cargo, "a".to_string()))
    );
    assert_eq!(own_name("Cargo.toml", b"[workspace]\nmembers = []\n"), None);
    assert_eq!(
        own_name("web/package.json", br#"{"name":"@acme/web"}"#),
        Some((Ecosystem::Npm, "@acme/web".to_string()))
    );
    assert_eq!(
        own_name("go.mod", b"module github.com/acme/tool\n\ngo 1.22\n"),
        Some((Ecosystem::Go, "github.com/acme/tool".to_string()))
    );
    assert_eq!(
        own_name("pyproject.toml", b"[tool.poetry]\nname = \"Flask_Login\"\n"),
        Some((Ecosystem::Python, "flask-login".to_string()))
    );
    assert_eq!(
        own_name("node_modules/x/package.json", br#"{"name":"x"}"#),
        None
    );
}

#[test]
fn pnpm_catalogs_and_a_lockfile_with_a_config_document_first() {
    let manifest =
        br#"{"dependencies":{"react":"catalog:","zod":"catalog:v3","app":"workspace:*"}}"#;
    let found: Vec<(String, String)> = parse("package.json", manifest)
        .into_iter()
        .map(|d| (d.name, d.wanted))
        .collect();
    assert_eq!(
        found,
        vec![
            ("react".to_string(), "catalog:".to_string()),
            ("zod".to_string(), "catalog:v3".to_string()),
        ]
    );
    let lock = "---\nlockfileVersion: '9.0'\nimporters:\n  .:\n    configDependencies: {}\n---\nlockfileVersion: '9.0'\ncatalogs:\n  default:\n    react:\n      specifier: 19.3.0\n      version: 19.3.0\nimporters:\n  apps/site:\n    dependencies:\n      react:\n        specifier: 'catalog:'\n        version: 19.3.0\n      sw:\n        specifier: npm:string-width@^4\n        version: string-width@4.2.3\n";
    let mut pinned = resolve("pnpm-lock.yaml", lock.as_bytes());
    pinned.sort();
    assert_eq!(
        pinned,
        vec![
            r(Ecosystem::Npm, "react", "19.3.0"),
            r(Ecosystem::Npm, "string-width", "4.2.3"),
        ]
    );
}

#[test]
fn npm_aliases_pin_the_real_package_in_every_lockfile() {
    let package_lock =
        br#"{"packages":{"node_modules/sw":{"name":"string-width","version":"4.2.3"}}}"#;
    assert_eq!(
        resolve("package-lock.json", package_lock),
        vec![r(Ecosystem::Npm, "string-width", "4.2.3")]
    );
    let berry = "__metadata:\n  version: 8\n\n\"string-width-cjs@npm:string-width@^4.2.0\":\n  version: 4.2.3\n  resolution: \"string-width@npm:4.2.3\"\n";
    assert_eq!(
        resolve("yarn.lock", berry.as_bytes()),
        vec![r(Ecosystem::Npm, "string-width", "4.2.3")]
    );
}

#[test]
fn dependency_groups_and_a_requirements_folder_are_read() {
    let pyproject = "[project]\nname = 'm'\ndependencies = ['httpx']\n[dependency-groups]\ndev = ['ruff', { include-group = 'docs' }]\ndocs = ['sphinx']\n";
    let mut found: Vec<(String, bool)> = parse("pyproject.toml", pyproject.as_bytes())
        .into_iter()
        .map(|d| (d.name, d.dev))
        .collect();
    found.sort();
    assert_eq!(
        found,
        vec![
            ("httpx".to_string(), false),
            ("ruff".to_string(), true),
            ("sphinx".to_string(), true),
        ]
    );
    assert!(is_manifest("requirements/base.txt"));
    assert!(!is_manifest("docs/notes.txt"));
    let dev = parse("requirements/dev.txt", b"pytest>=8\n");
    assert_eq!(dev.len(), 1);
    assert!(dev.iter().all(|d| d.dev));
    assert!(parse("requirements/base.txt", b"django\n")
        .iter()
        .all(|d| !d.dev));
}
