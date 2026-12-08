use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;
use toml::Table;
use yaml_rust2::{Yaml, YamlLoader};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Ecosystem {
    Npm,
    Cargo,
    Go,
    Python,
    Actions,
    RubyGems,
    Composer,
    NuGet,
    Maven,
}

impl Ecosystem {
    pub const EVERY: [Ecosystem; 9] = [
        Ecosystem::Npm,
        Ecosystem::Cargo,
        Ecosystem::Go,
        Ecosystem::Python,
        Ecosystem::Actions,
        Ecosystem::RubyGems,
        Ecosystem::Composer,
        Ecosystem::NuGet,
        Ecosystem::Maven,
    ];

    /// The ecosystem's name in a Report: `npm`, `cargo`, `go`, `python`, `actions`, `rubygems`, `composer`, `nuget` or `maven`.
    pub fn word(self) -> &'static str {
        match self {
            Ecosystem::Npm => "npm",
            Ecosystem::Cargo => "cargo",
            Ecosystem::Go => "go",
            Ecosystem::Python => "python",
            Ecosystem::Actions => "actions",
            Ecosystem::RubyGems => "rubygems",
            Ecosystem::Composer => "composer",
            Ecosystem::NuGet => "nuget",
            Ecosystem::Maven => "maven",
        }
    }

    /// The ecosystem a Report's word names.
    pub fn of_word(word: &str) -> Option<Ecosystem> {
        Ecosystem::EVERY.into_iter().find(|e| e.word() == word)
    }

    /// The ecosystem's name in OSV, such as `crates.io` or `GitHub Actions`.
    pub fn osv(self) -> &'static str {
        match self {
            Ecosystem::Npm => "npm",
            Ecosystem::Cargo => "crates.io",
            Ecosystem::Go => "Go",
            Ecosystem::Python => "PyPI",
            Ecosystem::Actions => "GitHub Actions",
            Ecosystem::RubyGems => "RubyGems",
            Ecosystem::Composer => "Packagist",
            Ecosystem::NuGet => "NuGet",
            Ecosystem::Maven => "Maven",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declared {
    pub ecosystem: Ecosystem,
    pub name: String,
    pub wanted: String,
    pub dev: bool,
}

const SKIPPED_FOLDERS: [&str; 3] = ["node_modules", "vendor", "third_party"];

fn skipped(path: &str) -> bool {
    path.split('/').any(|part| SKIPPED_FOLDERS.contains(&part))
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn is_workflow(path: &str) -> bool {
    let name = file_name(path);
    let yaml = name.ends_with(".yml") || name.ends_with(".yaml");
    (yaml && path.starts_with(".github/workflows/") && path.matches('/').count() == 2)
        || matches!(name, "action.yml" | "action.yaml")
}

fn is_dotnet_project(name: &str) -> bool {
    [".csproj", ".fsproj", ".vbproj"]
        .iter()
        .any(|ext| name.ends_with(ext))
        || matches!(name, "Directory.Packages.props" | "Directory.Build.props")
}

fn is_requirements(path: &str) -> bool {
    let name = file_name(path);
    name.ends_with(".txt")
        && (name.starts_with("requirements") || path.rsplit('/').nth(1) == Some("requirements"))
}

/// Whether a path is a manifest `parse` reads, outside `node_modules/`, `vendor/` and `third_party/`.
pub fn is_manifest(path: &str) -> bool {
    let name = file_name(path);
    !skipped(path)
        && (matches!(
            name,
            "package.json"
                | "Cargo.toml"
                | "go.mod"
                | "pyproject.toml"
                | "Gemfile"
                | "composer.json"
                | "pom.xml"
        ) || is_requirements(path)
            || is_workflow(path)
            || is_dotnet_project(name))
}

/// Whether a path is a lockfile `resolve` reads, outside `node_modules/`, `vendor/` and `third_party/`; `go.mod` is both.
pub fn is_lockfile(path: &str) -> bool {
    !skipped(path)
        && (is_workflow(path) || is_lockfile_name(path))
}

fn is_lockfile_name(path: &str) -> bool {
    matches!(
            file_name(path),
            "package-lock.json"
                | "pnpm-lock.yaml"
                | "yarn.lock"
                | "Cargo.lock"
                | "go.mod"
                | "poetry.lock"
                | "uv.lock"
                | "Gemfile.lock"
                | "composer.lock"
                | "packages.lock.json"
        )
}

/// The package a manifest defines itself: `[package] name` in Cargo.toml, `name` in package.json, the `module` of go.mod, or the project's name in pyproject.toml.
pub fn own_name(path: &str, bytes: &[u8]) -> Option<(Ecosystem, String)> {
    if skipped(path) {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    let toml_name = |keys: &[&[&str]]| -> Option<String> {
        let manifest = toml::from_str::<Table>(text).ok()?;
        keys.iter().find_map(|path| {
            let (last, parents) = path.split_last()?;
            let mut table = &manifest;
            for key in parents {
                table = table.get(*key)?.as_table()?;
            }
            table.get(*last)?.as_str().map(str::to_string)
        })
    };
    match file_name(path) {
        "package.json" => serde_json::from_str::<Value>(text)
            .ok()?
            .get("name")?
            .as_str()
            .map(|n| (Ecosystem::Npm, n.to_string())),
        "Cargo.toml" => toml_name(&[&["package", "name"]]).map(|n| (Ecosystem::Cargo, n)),
        "go.mod" => text.lines().find_map(|line| {
            let module = line.trim().strip_prefix("module ")?;
            Some((Ecosystem::Go, module.trim().trim_matches('"').to_string()))
        }),
        "pyproject.toml" => toml_name(&[&["project", "name"], &["tool", "poetry", "name"]])
            .map(|n| (Ecosystem::Python, python_name(&n))),
        "composer.json" => serde_json::from_str::<Value>(text)
            .ok()?
            .get("name")?
            .as_str()
            .map(|n| (Ecosystem::Composer, n.to_ascii_lowercase())),
        "pom.xml" => pom_own(text).map(|n| (Ecosystem::Maven, n)),
        _ => None,
    }
}

/// The direct dependencies a manifest declares; empty for a file that is not a manifest or cannot be read.
pub fn parse(path: &str, bytes: &[u8]) -> Vec<Declared> {
    if !is_manifest(path) {
        return Vec::new();
    }
    let Ok(text) = std::str::from_utf8(bytes) else {
        return Vec::new();
    };
    let name = file_name(path);
    match name {
        "package.json" => npm_manifest(text),
        "Cargo.toml" => cargo_manifest(text),
        "go.mod" => go_declared(text),
        "pyproject.toml" => pyproject(text),
        "Gemfile" => gemfile(text),
        "composer.json" => composer_manifest(text),
        "pom.xml" => pom_manifest(text),
        _ if is_workflow(path) => workflow(text),
        _ if is_dotnet_project(name) => dotnet_project(text),
        _ => {
            let dev = ["dev", "test", "lint", "doc"]
                .iter()
                .any(|word| name.contains(word));
            requirements(text, dev)
        }
    }
}

/// The version of each package a lockfile pins, as (ecosystem, name, version); a name can appear with several versions.
pub fn resolve(lockfile_path: &str, bytes: &[u8]) -> Vec<(Ecosystem, String, String)> {
    if !is_lockfile(lockfile_path) {
        return Vec::new();
    }
    let Ok(text) = std::str::from_utf8(bytes) else {
        return Vec::new();
    };
    let found: Vec<(String, String)> = match file_name(lockfile_path) {
        "package-lock.json" => package_lock(text),
        "pnpm-lock.yaml" => pnpm_lock(text),
        "yarn.lock" if text.contains("__metadata:") => yarn_berry(text),
        "yarn.lock" => yarn_classic(text),
        "Cargo.lock" => toml_packages(text, |p| {
            p.get("source")
                .and_then(toml::Value::as_str)
                .is_some_and(|s| s.starts_with("registry+") || s.starts_with("sparse+"))
        }),
        "go.mod" => go_requires(text)
            .into_iter()
            .map(|r| (r.path, r.version))
            .collect(),
        "poetry.lock" => toml_packages(text, |p| {
            p.get("source")
                .and_then(toml::Value::as_table)
                .and_then(|s| s.get("type"))
                .and_then(toml::Value::as_str)
                .is_none_or(|kind| kind == "legacy")
        }),
        "uv.lock" => toml_packages(text, |p| {
            p.get("source")
                .and_then(toml::Value::as_table)
                .is_some_and(|s| s.contains_key("registry"))
        }),
        "Gemfile.lock" => gemfile_lock(text),
        "composer.lock" => composer_lock(text),
        "packages.lock.json" => nuget_lock(text),
        _ if is_workflow(lockfile_path) => workflow_pins(text),
        _ => Vec::new(),
    };
    let ecosystem = match file_name(lockfile_path) {
        "Cargo.lock" => Ecosystem::Cargo,
        "go.mod" => Ecosystem::Go,
        "poetry.lock" | "uv.lock" => Ecosystem::Python,
        "Gemfile.lock" => Ecosystem::RubyGems,
        "composer.lock" => Ecosystem::Composer,
        "packages.lock.json" => Ecosystem::NuGet,
        _ if is_workflow(lockfile_path) => Ecosystem::Actions,
        _ => Ecosystem::Npm,
    };
    found
        .into_iter()
        .map(|(name, version)| {
            let name = match ecosystem {
                Ecosystem::Python => python_name(&name),
                _ => name,
            };
            (ecosystem, name, version)
        })
        .collect()
}

fn version_parts(version: &str) -> Vec<u64> {
    version
        .split(|c: char| !c.is_ascii_digit())
        .filter(|p| !p.is_empty())
        .filter_map(|p| p.parse().ok())
        .collect()
}

/// The numbers of a version's release, before any pre-release or build part, without trailing zeros: `v4.8.0-rc.2` is [4, 8].
pub fn version_core(version: &str) -> Vec<u64> {
    let (core, _) = split_core(version);
    let mut parts = version_parts(core);
    while parts.last() == Some(&0) {
        parts.pop();
    }
    parts
}

fn split_core(version: &str) -> (&str, &str) {
    let bare = version.trim().trim_start_matches(['v', 'V', '=']);
    let end = bare
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(bare.len());
    (
        bare.get(..end).unwrap_or_default(),
        bare.get(end..).unwrap_or_default(),
    )
}

/// Orders two versions by their release numbers, a stable release after its pre-releases, then by every number in them.
pub fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    use crate::registry::is_prerelease;
    version_core(a)
        .cmp(&version_core(b))
        .then_with(|| is_prerelease(b).cmp(&is_prerelease(a)))
        .then_with(|| version_parts(split_core(a).1).cmp(&version_parts(split_core(b).1)))
}

/// The pinned version that best fits a wanted range: the exact one, else the highest with the same leading number (major, or major.minor below 1), else the highest.
pub fn pick<'a>(wanted: &str, versions: &[&'a str]) -> Option<&'a str> {
    let wanted = wanted.trim();
    let bare = wanted.trim_start_matches(['=', 'v', ' ']);
    if let Some(exact) = versions.iter().find(|v| v.trim_start_matches('v') == bare) {
        return Some(exact);
    }
    let want = version_parts(wanted);
    let prefix = match want.first() {
        Some(0) => want.get(..2).unwrap_or(&want),
        Some(_) => want.get(..1).unwrap_or(&want),
        None => &[],
    };
    let highest =
        |candidates: Vec<&'a str>| candidates.into_iter().max_by_key(|v| version_parts(v));
    let fitting: Vec<&str> = versions
        .iter()
        .copied()
        .filter(|v| !prefix.is_empty() && version_parts(v).starts_with(prefix))
        .collect();
    highest(fitting).or_else(|| highest(versions.to_vec()))
}

fn npm_spec(name: &str, spec: &str) -> Option<(String, String)> {
    let spec = spec.trim();
    if let Some(alias) = spec.strip_prefix("npm:") {
        let (real, range) = split_descriptor(alias);
        return Some((real.to_string(), range.unwrap_or_default().to_string()));
    }
    if spec.starts_with("catalog:") {
        return Some((name.to_string(), spec.to_string()));
    }
    (!spec.contains(':') && !spec.contains('/')).then(|| (name.to_string(), spec.to_string()))
}

fn split_descriptor(descriptor: &str) -> (&str, Option<&str>) {
    let at = descriptor
        .get(1..)
        .and_then(|rest| rest.find('@'))
        .map(|i| i + 1);
    match at {
        Some(i) => (
            descriptor.get(..i).unwrap_or(descriptor),
            descriptor.get(i + 1..),
        ),
        None => (descriptor, None),
    }
}

fn npm_manifest(text: &str) -> Vec<Declared> {
    let Ok(manifest) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    [
        ("dependencies", false),
        ("devDependencies", true),
        ("optionalDependencies", false),
    ]
    .into_iter()
    .flat_map(|(section, dev)| {
        manifest
            .get(section)
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(move |(name, spec)| {
                let (name, wanted) = npm_spec(name, spec.as_str()?)?;
                Some(Declared {
                    ecosystem: Ecosystem::Npm,
                    name,
                    wanted,
                    dev,
                })
            })
    })
    .collect()
}

fn package_lock(text: &str) -> Vec<(String, String)> {
    let Ok(lock) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    lock.get("packages")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(key, entry)| {
            key.matches("node_modules/").count() == 1
                && entry.get("link").and_then(Value::as_bool) != Some(true)
        })
        .filter_map(|(key, entry)| {
            let (_, name) = key.split_once("node_modules/")?;
            let name = entry.get("name").and_then(Value::as_str).unwrap_or(name);
            let version = entry.get("version")?.as_str()?;
            Some((name.to_string(), version.to_string()))
        })
        .collect()
}

fn yaml_get<'a>(yaml: &'a Yaml, key: &str) -> Option<&'a Yaml> {
    yaml.as_hash()?.get(&Yaml::String(key.to_string()))
}

fn scalar(yaml: &Yaml) -> Option<String> {
    match yaml {
        Yaml::String(s) | Yaml::Real(s) => Some(s.clone()),
        Yaml::Integer(i) => Some(i.to_string()),
        _ => None,
    }
}

fn load_yaml(text: &str) -> Option<Yaml> {
    YamlLoader::load_from_str(text).ok()?.into_iter().next()
}

fn pnpm_lock(text: &str) -> Vec<(String, String)> {
    let Ok(documents) = YamlLoader::load_from_str(text) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for importer in documents
        .iter()
        .filter_map(|doc| yaml_get(doc, "importers").and_then(Yaml::as_hash))
        .flat_map(|importers| importers.values())
    {
        for section in ["dependencies", "devDependencies", "optionalDependencies"] {
            let Some(deps) = yaml_get(importer, section).and_then(Yaml::as_hash) else {
                continue;
            };
            for (name, entry) in deps {
                let version = yaml_get(entry, "version")
                    .and_then(scalar)
                    .or_else(|| scalar(entry));
                let (Some(name), Some(version)) = (name.as_str(), version) else {
                    continue;
                };
                let version = version.split(['(', '_']).next().unwrap_or_default();
                let (name, version) = match split_descriptor(version) {
                    (real, Some(v)) => (real, v),
                    (_, None) => (name, version),
                };
                if !version.is_empty() && !version.contains(':') && !version.contains('/') {
                    found.push((name.to_string(), version.to_string()));
                }
            }
        }
    }
    found
}

fn local_range(range: &str) -> bool {
    ["workspace:", "file:", "link:", "portal:", "patch:", "exec:"]
        .iter()
        .any(|p| range.starts_with(p))
}

fn yarn_classic(text: &str) -> Vec<(String, String)> {
    let mut found = Vec::new();
    let mut current: Option<String> = None;
    for line in text.lines() {
        if line.starts_with('#') || line.trim().is_empty() {
            continue;
        }
        if !line.starts_with(' ') {
            let first = line
                .trim_end_matches(':')
                .split(',')
                .next()
                .unwrap_or_default()
                .trim()
                .trim_matches('"');
            let (name, range) = split_descriptor(first);
            current = (!range.is_some_and(local_range)).then(|| name.to_string());
            continue;
        }
        if let (Some(name), Some(version)) = (&current, line.trim().strip_prefix("version ")) {
            found.push((name.clone(), version.trim().trim_matches('"').to_string()));
            current = None;
        }
    }
    found
}

fn yarn_berry(text: &str) -> Vec<(String, String)> {
    let Some(lock) = load_yaml(text) else {
        return Vec::new();
    };
    let Some(entries) = lock.as_hash() else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|(key, entry)| {
            let key = key.as_str()?;
            if key == "__metadata" {
                return None;
            }
            let resolution = yaml_get(entry, "resolution").and_then(scalar)?;
            let (name, how) = split_descriptor(&resolution);
            if how.is_some_and(local_range) {
                return None;
            }
            let version = yaml_get(entry, "version").and_then(scalar)?;
            Some((name.to_string(), version))
        })
        .collect()
}

fn cargo_section(table: &Table, dev: bool, found: &mut Vec<Declared>) {
    for (key, spec) in table {
        let (name, wanted) = match spec {
            toml::Value::String(version) => (key.clone(), version.clone()),
            toml::Value::Table(t) => {
                if t.contains_key("path") || t.contains_key("git") {
                    continue;
                }
                let name = t
                    .get("package")
                    .and_then(toml::Value::as_str)
                    .unwrap_or(key)
                    .to_string();
                let wanted = t
                    .get("version")
                    .and_then(toml::Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                (name, wanted)
            }
            _ => continue,
        };
        found.push(Declared {
            ecosystem: Ecosystem::Cargo,
            name,
            wanted,
            dev,
        });
    }
}

fn cargo_sections(table: &Table, found: &mut Vec<Declared>) {
    for (section, dev) in [
        ("dependencies", false),
        ("dev-dependencies", true),
        ("build-dependencies", false),
    ] {
        if let Some(t) = table.get(section).and_then(toml::Value::as_table) {
            cargo_section(t, dev, found);
        }
    }
}

fn cargo_manifest(text: &str) -> Vec<Declared> {
    let Ok(manifest) = toml::from_str::<Table>(text) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    cargo_sections(&manifest, &mut found);
    if let Some(targets) = manifest.get("target").and_then(toml::Value::as_table) {
        for target in targets.values().filter_map(toml::Value::as_table) {
            cargo_sections(target, &mut found);
        }
    }
    if let Some(shared) = manifest
        .get("workspace")
        .and_then(|w| w.get("dependencies"))
        .and_then(toml::Value::as_table)
    {
        cargo_section(shared, false, &mut found);
    }
    found
}

fn toml_packages(text: &str, keep: impl Fn(&Table) -> bool) -> Vec<(String, String)> {
    let Ok(lock) = toml::from_str::<Table>(text) else {
        return Vec::new();
    };
    lock.get("package")
        .and_then(toml::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(toml::Value::as_table)
        .filter(|p| keep(p))
        .filter_map(|p| {
            let name = p.get("name")?.as_str()?;
            let version = p.get("version")?.as_str()?;
            Some((name.to_string(), version.to_string()))
        })
        .collect()
}

struct Require {
    path: String,
    version: String,
    indirect: bool,
}

fn go_requires(text: &str) -> Vec<Require> {
    let mut requires = Vec::new();
    let mut replaced = BTreeSet::new();
    let mut block: Option<&str> = None;
    for line in text.lines() {
        let line = line.trim();
        let (code, comment) = line.split_once("//").unwrap_or((line, ""));
        let code = code.trim();
        let entry = match block {
            Some(_) if code == ")" => {
                block = None;
                continue;
            }
            Some(kind) => Some((kind, code)),
            None => {
                let (word, rest) = code.split_once(char::is_whitespace).unwrap_or((code, ""));
                let rest = rest.trim();
                match word {
                    "require" if rest == "(" => {
                        block = Some("require");
                        None
                    }
                    "replace" if rest == "(" => {
                        block = Some("replace");
                        None
                    }
                    "require" | "replace" => Some((word, rest)),
                    _ => None,
                }
            }
        };
        let Some((kind, entry)) = entry else {
            continue;
        };
        if kind == "replace" {
            if let Some((old, _)) = entry.split_once("=>") {
                if let Some(path) = old.split_whitespace().next() {
                    replaced.insert(path.to_string());
                }
            }
            continue;
        }
        let mut parts = entry.split_whitespace();
        if let (Some(path), Some(version)) = (parts.next(), parts.next()) {
            requires.push(Require {
                path: path.to_string(),
                version: version.to_string(),
                indirect: comment.trim().split(';').any(|c| c.trim() == "indirect"),
            });
        }
    }
    requires.retain(|r| !replaced.contains(&r.path));
    requires
}

fn go_declared(text: &str) -> Vec<Declared> {
    go_requires(text)
        .into_iter()
        .filter(|r| !r.indirect)
        .map(|r| Declared {
            ecosystem: Ecosystem::Go,
            name: r.path,
            wanted: r.version,
            dev: false,
        })
        .collect()
}

/// A Python package name as PyPI compares names: lower case, with each run of `-`, `_` and `.` as one `-`.
pub fn python_name(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    for c in name.trim().chars() {
        if matches!(c, '-' | '_' | '.') {
            if !out.ends_with('-') {
                out.push('-');
            }
        } else {
            out.push(c.to_ascii_lowercase());
        }
    }
    out
}

fn pep508(requirement: &str) -> Option<(String, String)> {
    let requirement = requirement.split(';').next()?.trim();
    let end = requirement
        .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')))
        .unwrap_or(requirement.len());
    let name = requirement.get(..end)?;
    if name.is_empty() {
        return None;
    }
    let mut rest = requirement.get(end..)?.trim();
    if rest.starts_with('[') {
        rest = rest.split_once(']').map_or("", |(_, r)| r).trim();
    }
    if rest.starts_with('@') {
        return None;
    }
    let wanted = rest.trim_start_matches('(').trim_end_matches(')').trim();
    Some((python_name(name), wanted.to_string()))
}

fn python(name: String, wanted: String, dev: bool) -> Declared {
    Declared {
        ecosystem: Ecosystem::Python,
        name,
        wanted,
        dev,
    }
}

fn requirements(text: &str, dev: bool) -> Vec<Declared> {
    text.lines()
        .map(|line| line.split(" #").next().unwrap_or_default().trim())
        .map(|line| line.trim_end_matches('\\').trim())
        .filter(|line| !line.is_empty() && !line.starts_with('#') && !line.starts_with('-'))
        .filter(|line| !line.contains("://") && !line.starts_with("git+"))
        .filter_map(pep508)
        .map(|(name, wanted)| python(name, wanted, dev))
        .collect()
}

fn dev_group(group: &str) -> bool {
    let group = group.to_ascii_lowercase();
    ["dev", "test", "lint", "doc", "type", "check"]
        .iter()
        .any(|word| group.contains(word))
}

fn poetry_section(table: &Table, dev: bool, found: &mut Vec<Declared>) {
    for (name, spec) in table {
        if name == "python" {
            continue;
        }
        let spec = match spec {
            toml::Value::Array(options) => options.first().unwrap_or(spec),
            _ => spec,
        };
        let wanted = match spec {
            toml::Value::String(version) => version.clone(),
            toml::Value::Table(t) => {
                if ["path", "git", "url", "file"]
                    .iter()
                    .any(|k| t.contains_key(*k))
                {
                    continue;
                }
                t.get("version")
                    .and_then(toml::Value::as_str)
                    .unwrap_or_default()
                    .to_string()
            }
            _ => continue,
        };
        found.push(python(python_name(name), wanted, dev));
    }
}

fn pyproject(text: &str) -> Vec<Declared> {
    let Ok(manifest) = toml::from_str::<Table>(text) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    let list = |value: Option<&toml::Value>, dev: bool, found: &mut Vec<Declared>| {
        for requirement in value
            .and_then(toml::Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(toml::Value::as_str)
        {
            if let Some((name, wanted)) = pep508(requirement) {
                found.push(python(name, wanted, dev));
            }
        }
    };
    if let Some(project) = manifest.get("project").and_then(toml::Value::as_table) {
        list(project.get("dependencies"), false, &mut found);
        if let Some(groups) = project
            .get("optional-dependencies")
            .and_then(toml::Value::as_table)
        {
            for (group, deps) in groups {
                list(Some(deps), dev_group(group), &mut found);
            }
        }
    }
    if let Some(groups) = manifest
        .get("dependency-groups")
        .and_then(toml::Value::as_table)
    {
        for deps in groups.values() {
            list(Some(deps), true, &mut found);
        }
    }
    let poetry = manifest
        .get("tool")
        .and_then(|t| t.get("poetry"))
        .and_then(toml::Value::as_table);
    if let Some(poetry) = poetry {
        if let Some(t) = poetry.get("dependencies").and_then(toml::Value::as_table) {
            poetry_section(t, false, &mut found);
        }
        if let Some(t) = poetry
            .get("dev-dependencies")
            .and_then(toml::Value::as_table)
        {
            poetry_section(t, true, &mut found);
        }
        if let Some(groups) = poetry.get("group").and_then(toml::Value::as_table) {
            for (group, body) in groups {
                if let Some(t) = body.get("dependencies").and_then(toml::Value::as_table) {
                    poetry_section(t, group != "main", &mut found);
                }
            }
        }
    }
    found
}

fn quoted(text: &str) -> Option<&str> {
    let text = text.trim();
    let quote = text.chars().next().filter(|c| *c == '"' || *c == '\'')?;
    let rest = text.get(1..)?;
    rest.find(quote).and_then(|end| rest.get(..end))
}

fn ruby_dev(text: &str) -> bool {
    text.contains("development") || text.contains("test")
}

fn gemfile(text: &str) -> Vec<Declared> {
    let mut found = Vec::new();
    let mut groups: Vec<bool> = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('#') || line.is_empty() {
            continue;
        }
        let code = line.split(" #").next().unwrap_or(line).trim();
        let inherited = groups.last().copied().unwrap_or(false);
        if code == "end" {
            groups.pop();
            continue;
        }
        if code.ends_with(" do") || code.ends_with(" do |") || code.contains(" do |") {
            let opens_group = code.starts_with("group ") || code.starts_with("group(");
            groups.push(if opens_group { ruby_dev(code) } else { inherited });
            continue;
        }
        let Some(args) = code
            .strip_prefix("gem ")
            .or_else(|| code.strip_prefix("gem("))
        else {
            continue;
        };
        let parts: Vec<&str> = args.trim_end_matches(')').split(',').map(str::trim).collect();
        let Some(name) = parts.first().and_then(|p| quoted(p)) else {
            continue;
        };
        let options: Vec<&str> = parts
            .iter()
            .skip(1)
            .copied()
            .filter(|p| quoted(p).is_none())
            .collect();
        let local = options.iter().any(|o| {
            ["path", "git", "github"]
                .iter()
                .any(|k| o.starts_with(&format!("{k}:")) || o.starts_with(&format!(":{k}")))
        });
        if local {
            continue;
        }
        let versions: Vec<&str> = parts.iter().skip(1).filter_map(|p| quoted(p)).collect();
        let grouped = options
            .iter()
            .any(|o| (o.starts_with("group") || o.starts_with(":group")) && ruby_dev(o));
        found.push(Declared {
            ecosystem: Ecosystem::RubyGems,
            name: name.to_string(),
            wanted: versions.join(", "),
            dev: inherited || grouped,
        });
    }
    found
}

fn gemfile_lock(text: &str) -> Vec<(String, String)> {
    let mut found = Vec::new();
    let mut section = "";
    for line in text.lines() {
        if !line.starts_with(' ') {
            section = line.trim();
            continue;
        }
        if section != "GEM" || !line.starts_with("    ") || line.starts_with("     ") {
            continue;
        }
        let entry = line.trim();
        let Some((name, rest)) = entry.split_once(" (") else {
            continue;
        };
        let version = rest.trim_end_matches(')');
        let version = version.split('-').next().unwrap_or(version);
        found.push((name.to_string(), version.to_string()));
    }
    found
}

fn composer_manifest(text: &str) -> Vec<Declared> {
    let Ok(manifest) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    [("require", false), ("require-dev", true)]
        .into_iter()
        .flat_map(|(section, dev)| {
            manifest
                .get(section)
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
                .filter(|(name, _)| name.contains('/'))
                .filter_map(move |(name, spec)| {
                    Some(Declared {
                        ecosystem: Ecosystem::Composer,
                        name: name.to_ascii_lowercase(),
                        wanted: spec.as_str()?.to_string(),
                        dev,
                    })
                })
        })
        .collect()
}

fn composer_lock(text: &str) -> Vec<(String, String)> {
    let Ok(lock) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    ["packages", "packages-dev"]
        .iter()
        .filter_map(|section| lock.get(*section).and_then(Value::as_array))
        .flatten()
        .filter_map(|p| {
            let name = p.get("name")?.as_str()?.to_ascii_lowercase();
            let version = p.get("version")?.as_str()?;
            (!version.starts_with("dev-"))
                .then(|| (name, version.trim_start_matches('v').to_string()))
        })
        .collect()
}

fn attribute(tag: &str, name: &str) -> Option<String> {
    let at = tag.find(&format!("{name}="))?;
    quoted(tag.get(at + name.len() + 1..)?).map(str::to_string)
}

fn xml_text(text: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let start = text.find(&open)? + open.len();
    let end = text.get(start..)?.find(&format!("</{tag}>"))? + start;
    Some(text.get(start..end)?.trim().to_string())
}

fn dotnet_project(text: &str) -> Vec<Declared> {
    let mut found = Vec::new();
    for element in ["<PackageReference", "<PackageVersion", "<GlobalPackageReference"] {
        let mut rest = text;
        while let Some(at) = rest.find(element) {
            let Some(after) = rest.get(at + element.len()..) else {
                break;
            };
            rest = after;
            if !after.starts_with(char::is_whitespace) {
                continue;
            }
            let Some(close) = after.find('>') else {
                break;
            };
            let tag = after.get(..close).unwrap_or_default();
            let body = if tag.ends_with('/') {
                ""
            } else {
                let closing = format!("</{}>", element.trim_start_matches('<'));
                let end = after.find(&closing).unwrap_or(close);
                after.get(close..end).unwrap_or_default()
            };
            let Some(name) = attribute(tag, "Include") else {
                continue;
            };
            let version = attribute(tag, "Version")
                .or_else(|| attribute(tag, "VersionOverride"))
                .or_else(|| xml_text(body, "Version"))
                .unwrap_or_default();
            let version = if version.contains("$(") {
                String::new()
            } else {
                version.trim_matches(['[', ']']).to_string()
            };
            let private = attribute(tag, "PrivateAssets")
                .or_else(|| xml_text(body, "PrivateAssets"))
                .is_some_and(|p| p.eq_ignore_ascii_case("all"));
            found.push(Declared {
                ecosystem: Ecosystem::NuGet,
                name,
                wanted: version,
                dev: private,
            });
        }
    }
    found
}

fn nuget_lock(text: &str) -> Vec<(String, String)> {
    let Ok(lock) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    lock.get("dependencies")
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(|frameworks| frameworks.values())
        .filter_map(Value::as_object)
        .flatten()
        .filter(|(_, entry)| entry.get("type").and_then(Value::as_str) != Some("Project"))
        .filter_map(|(name, entry)| {
            let version = entry.get("resolved")?.as_str()?;
            Some((name.clone(), version.to_string()))
        })
        .collect()
}

fn without_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("<!--") {
        out.push_str(rest.get(..start).unwrap_or_default());
        rest = rest
            .get(start..)
            .and_then(|r| r.find("-->").and_then(|end| r.get(end + 3..)))
            .unwrap_or_default();
    }
    out.push_str(rest);
    out
}

fn xml_blocks<'a>(text: &'a str, tag: &str) -> Vec<&'a str> {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find(&open) {
        let Some(inner) = rest.get(start + open.len()..) else {
            break;
        };
        let Some(end) = inner.find(&close) else {
            break;
        };
        found.push(inner.get(..end).unwrap_or_default());
        rest = inner.get(end + close.len()..).unwrap_or_default();
    }
    found
}

fn xml_without(text: &str, tag: &str) -> String {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(&open) {
        out.push_str(rest.get(..start).unwrap_or_default());
        rest = rest
            .get(start..)
            .and_then(|r| r.find(&close).and_then(|end| r.get(end + close.len()..)))
            .unwrap_or_default();
    }
    out.push_str(rest);
    out
}

fn pom_head(text: &str) -> String {
    [
        "parent",
        "dependencies",
        "dependencyManagement",
        "build",
        "profiles",
        "reporting",
        "properties",
        "modules",
    ]
    .iter()
    .fold(text.to_string(), |t, tag| xml_without(&t, tag))
}

fn pom_group(text: &str) -> Option<String> {
    xml_text(&pom_head(text), "groupId").or_else(|| {
        xml_blocks(text, "parent")
            .first()
            .and_then(|p| xml_text(p, "groupId"))
    })
}

fn pom_own(text: &str) -> Option<String> {
    let text = without_comments(text);
    let artifact = xml_text(&pom_head(&text), "artifactId")?;
    Some(format!("{}:{artifact}", pom_group(&text)?))
}

fn pom_properties(text: &str) -> BTreeMap<String, String> {
    let mut found = BTreeMap::new();
    for block in xml_blocks(text, "properties") {
        let mut rest = block;
        while let Some(start) = rest.find('<') {
            let Some(after) = rest.get(start + 1..) else {
                break;
            };
            let Some(close) = after.find('>') else {
                break;
            };
            let name = after.get(..close).unwrap_or_default();
            rest = after.get(close + 1..).unwrap_or_default();
            if name.starts_with('/') || name.ends_with('/') || name.contains(' ') {
                continue;
            }
            if let Some(end) = rest.find(&format!("</{name}>")) {
                found.insert(
                    name.to_string(),
                    rest.get(..end).unwrap_or_default().trim().to_string(),
                );
                rest = rest.get(end..).unwrap_or_default();
            }
        }
    }
    found
}

fn pom_manifest(text: &str) -> Vec<Declared> {
    let text = without_comments(text);
    let properties = pom_properties(&text);
    let body = xml_without(&text, "plugins");
    let body = xml_without(&body, "parent");
    xml_blocks(&body, "dependency")
        .into_iter()
        .filter_map(|block| {
            let block = xml_without(block, "exclusions");
            let group = xml_text(&block, "groupId")?;
            let artifact = xml_text(&block, "artifactId")?;
            let version = xml_text(&block, "version").unwrap_or_default();
            if version.contains("project.version") || group.contains("${") {
                return None;
            }
            let version = match version
                .strip_prefix("${")
                .and_then(|v| v.strip_suffix('}'))
            {
                Some(key) => properties
                    .get(key)
                    .filter(|v| !v.contains("${"))
                    .cloned()
                    .unwrap_or_default(),
                None => version,
            };
            let scope = xml_text(&block, "scope").unwrap_or_default();
            if scope == "import" {
                return None;
            }
            Some(Declared {
                ecosystem: Ecosystem::Maven,
                name: format!("{group}:{artifact}"),
                wanted: version.trim_matches(['[', ']']).to_string(),
                dev: matches!(scope.as_str(), "test" | "provided"),
            })
        })
        .collect()
}

struct Uses {
    name: String,
    reference: String,
    comment: String,
}

fn uses_lines(text: &str) -> Vec<Uses> {
    text.lines()
        .filter_map(|line| {
            let mut line = line.trim_start();
            while let Some(rest) = line.strip_prefix("- ") {
                line = rest.trim_start();
            }
            let value = line.strip_prefix("uses:")?;
            let (value, comment) = value.split_once(" #").unwrap_or((value, ""));
            let value = value.trim().trim_matches(['"', '\'']);
            if value.starts_with("./") || value.starts_with("docker://") {
                return None;
            }
            let (target, reference) = value.rsplit_once('@')?;
            let mut parts = target.split('/');
            let (owner, repo) = (parts.next()?, parts.next()?);
            if owner.is_empty() || repo.is_empty() || reference.is_empty() {
                return None;
            }
            Some(Uses {
                name: format!("{owner}/{repo}").to_ascii_lowercase(),
                reference: reference.to_string(),
                comment: comment.trim().to_string(),
            })
        })
        .collect()
}

/// Whether an Action's ref is a whole commit id.
pub fn is_commit_ref(reference: &str) -> bool {
    reference.len() == 40 && reference.bytes().all(|b| b.is_ascii_hexdigit())
}

fn workflow(text: &str) -> Vec<Declared> {
    uses_lines(text)
        .into_iter()
        .map(|u| Declared {
            ecosystem: Ecosystem::Actions,
            name: u.name,
            wanted: u.reference,
            dev: true,
        })
        .collect()
}

fn full_version(text: &str) -> bool {
    let bare = text.trim_start_matches('v');
    bare.split('.').count() >= 3 && bare.starts_with(|c: char| c.is_ascii_digit())
}

fn workflow_pins(text: &str) -> Vec<(String, String)> {
    uses_lines(text)
        .into_iter()
        .filter_map(|u| {
            if is_commit_ref(&u.reference) {
                let tag = u
                    .comment
                    .split_whitespace()
                    .map(|w| w.trim_start_matches("tag=").trim_start_matches("pin@"))
                    .find(|w| w.trim_start_matches('v').starts_with(|c: char| c.is_ascii_digit()))?;
                Some((u.name, tag.to_string()))
            } else {
                full_version(&u.reference).then_some((u.name, u.reference))
            }
        })
        .collect()
}
