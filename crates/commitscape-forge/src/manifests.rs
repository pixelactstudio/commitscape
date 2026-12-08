use std::collections::BTreeSet;

use serde_json::Value;
use toml::Table;
use yaml_rust2::{Yaml, YamlLoader};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Ecosystem {
    Npm,
    Cargo,
    Go,
    Python,
}

impl Ecosystem {
    /// The ecosystem's name in a Report: `npm`, `cargo`, `go` or `python`.
    pub fn word(self) -> &'static str {
        match self {
            Ecosystem::Npm => "npm",
            Ecosystem::Cargo => "cargo",
            Ecosystem::Go => "go",
            Ecosystem::Python => "python",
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
            "package.json" | "Cargo.toml" | "go.mod" | "pyproject.toml"
        ) || is_requirements(path))
}

/// Whether a path is a lockfile `resolve` reads, outside `node_modules/`, `vendor/` and `third_party/`; `go.mod` is both.
pub fn is_lockfile(path: &str) -> bool {
    !skipped(path)
        && matches!(
            file_name(path),
            "package-lock.json"
                | "pnpm-lock.yaml"
                | "yarn.lock"
                | "Cargo.lock"
                | "go.mod"
                | "poetry.lock"
                | "uv.lock"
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
        _ => Vec::new(),
    };
    let ecosystem = match file_name(lockfile_path) {
        "Cargo.lock" => Ecosystem::Cargo,
        "go.mod" => Ecosystem::Go,
        "poetry.lock" | "uv.lock" => Ecosystem::Python,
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
