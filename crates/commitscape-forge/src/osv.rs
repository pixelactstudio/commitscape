use std::cmp::Ordering;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::manifests::{compare_versions, python_name, Ecosystem};
use crate::registry::{instant, RegistryError};

pub const BATCH: usize = 1000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Query {
    pub ecosystem: Ecosystem,
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Advisory {
    pub id: String,
    pub aliases: Vec<String>,
    pub summary: Option<String>,
    pub severity: Option<String>,
    pub score: Option<f64>,
    pub published: Option<i64>,
    pub affected: Vec<Affected>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Affected {
    pub ecosystem: String,
    pub name: String,
    pub ranges: Vec<Vec<(String, String)>>,
}

/// The body of an OSV `/v1/querybatch` request: each package's ecosystem, name and version, and nothing else.
pub fn batch_body(queries: &[Query]) -> Value {
    let queries: Vec<Value> = queries
        .iter()
        .map(|q| {
            json!({
                "package": { "ecosystem": q.ecosystem.osv(), "name": q.name },
                "version": q.version,
            })
        })
        .collect();
    json!({ "queries": queries })
}

/// The advisory ids an answer to `/v1/querybatch` gives for each query, in the order asked.
pub fn batch_ids(body: &[u8], asked: usize) -> Result<Vec<Vec<String>>, RegistryError> {
    Ok(batch_found(body, asked)?
        .into_iter()
        .map(|found| found.into_iter().map(|(id, _)| id).collect())
        .collect())
}

/// The advisories an answer to `/v1/querybatch` gives for each query, in the order asked: each one's id and when it was last modified.
pub fn batch_found(
    body: &[u8],
    asked: usize,
) -> Result<Vec<Vec<(String, String)>>, RegistryError> {
    let answer: Value =
        serde_json::from_slice(body).map_err(|e| RegistryError::Unreadable(e.to_string()))?;
    let results = answer
        .get("results")
        .and_then(Value::as_array)
        .ok_or_else(|| RegistryError::Unreadable("no results in the answer".to_string()))?;
    Ok((0..asked)
        .map(|i| {
            results
                .get(i)
                .and_then(|r| r.get("vulns"))
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|v| {
                    let modified = v.get("modified").and_then(Value::as_str);
                    Some((
                        v.get("id")?.as_str()?.to_string(),
                        modified.unwrap_or_default().to_string(),
                    ))
                })
                .collect()
        })
        .collect())
}

fn word_of(text: &str) -> Option<String> {
    match text.trim().to_ascii_lowercase().as_str() {
        "critical" => Some("critical".to_string()),
        "high" => Some("high".to_string()),
        "moderate" | "medium" => Some("medium".to_string()),
        "low" => Some("low".to_string()),
        _ => None,
    }
}

/// The word for a CVSS base score: critical from 9, high from 7, medium from 4, low above 0.
pub fn severity_of_score(score: f64) -> Option<String> {
    let word = if score >= 9.0 {
        "critical"
    } else if score >= 7.0 {
        "high"
    } else if score >= 4.0 {
        "medium"
    } else if score > 0.0 {
        "low"
    } else {
        return None;
    };
    Some(word.to_string())
}

fn round_up(value: f64) -> f64 {
    let whole = (value * 100_000.0).round() as i64;
    if whole % 10_000 == 0 {
        whole as f64 / 100_000.0
    } else {
        ((whole / 10_000) + 1) as f64 / 10.0
    }
}

/// The base score of a CVSS 3.0 or 3.1 vector, such as `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` (9.8); None for any other vector.
pub fn cvss3_score(vector: &str) -> Option<f64> {
    let mut parts = vector.split('/');
    if !parts.next()?.starts_with("CVSS:3") {
        return None;
    }
    let metrics: Vec<(&str, &str)> = parts.filter_map(|p| p.split_once(':')).collect();
    let get = |key: &str| metrics.iter().find(|(k, _)| *k == key).map(|(_, v)| *v);
    let changed = get("S")? == "C";
    let av = match get("AV")? {
        "N" => 0.85,
        "A" => 0.62,
        "L" => 0.55,
        "P" => 0.2,
        _ => return None,
    };
    let ac = match get("AC")? {
        "L" => 0.77,
        "H" => 0.44,
        _ => return None,
    };
    let pr = match (get("PR")?, changed) {
        ("N", _) => 0.85,
        ("L", false) => 0.62,
        ("L", true) => 0.68,
        ("H", false) => 0.27,
        ("H", true) => 0.5,
        _ => return None,
    };
    let ui = match get("UI")? {
        "N" => 0.85,
        "R" => 0.62,
        _ => return None,
    };
    let cia = |key: &str| match get(key) {
        Some("H") => Some(0.56),
        Some("L") => Some(0.22),
        Some("N") => Some(0.0),
        _ => None,
    };
    let iss: f64 = 1.0 - (1.0 - cia("C")?) * (1.0 - cia("I")?) * (1.0 - cia("A")?);
    let impact: f64 = if changed {
        7.52 * (iss - 0.029) - 3.25 * (iss - 0.02).powi(15)
    } else {
        6.42 * iss
    };
    if impact <= 0.0 {
        return Some(0.0);
    }
    let exploitability: f64 = 8.22 * av * ac * pr * ui;
    Some(if changed {
        round_up((1.08 * (impact + exploitability)).min(10.0))
    } else {
        round_up((impact + exploitability).min(10.0))
    })
}

fn str_at(value: &Value, pointer: &str) -> Option<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// An advisory from OSV's `/v1/vulns/<id>`: its aliases, summary, severity (from the database's own word, else a CVSS 3 vector), when it was published, and the version ranges it affects.
pub fn advisory_from(body: &[u8]) -> Result<Advisory, RegistryError> {
    let v: Value =
        serde_json::from_slice(body).map_err(|e| RegistryError::Unreadable(e.to_string()))?;
    let id = str_at(&v, "/id")
        .ok_or_else(|| RegistryError::Unreadable("no id in the answer".to_string()))?;
    let affected_values: Vec<&Value> = v
        .get("affected")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .collect();
    let score = v
        .get("severity")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|s| str_at(s, "/score"))
        .find_map(|vector| cvss3_score(&vector));
    let named = str_at(&v, "/database_specific/severity")
        .and_then(|w| word_of(&w))
        .or_else(|| {
            affected_values
                .iter()
                .find_map(|a| str_at(a, "/ecosystem_specific/severity").and_then(|w| word_of(&w)))
        });
    let affected = affected_values
        .iter()
        .filter_map(|a| {
            Some(Affected {
                ecosystem: str_at(a, "/package/ecosystem")?,
                name: str_at(a, "/package/name")?,
                ranges: a
                    .get("ranges")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter(|r| str_at(r, "/type").as_deref() != Some("GIT"))
                    .map(|r| {
                        r.get("events")
                            .and_then(Value::as_array)
                            .into_iter()
                            .flatten()
                            .filter_map(|e| {
                                let (kind, version) = e.as_object()?.iter().next()?;
                                Some((kind.clone(), version.as_str()?.to_string()))
                            })
                            .collect()
                    })
                    .collect(),
            })
        })
        .collect();
    Ok(Advisory {
        aliases: v
            .get("aliases")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        summary: str_at(&v, "/summary"),
        severity: named.or_else(|| score.and_then(severity_of_score)),
        score,
        published: str_at(&v, "/published").as_deref().and_then(instant),
        affected,
        id,
    })
}

fn same_name(ecosystem: Ecosystem, a: &str, b: &str) -> bool {
    match ecosystem {
        Ecosystem::Python => python_name(a) == python_name(b),
        _ => a.eq_ignore_ascii_case(b),
    }
}

fn at_or_after(version: &str, introduced: &str) -> bool {
    introduced == "0" || compare_versions(version, introduced) != Ordering::Less
}

impl Advisory {
    /// The version that fixes this advisory for a package at `version`: the `fixed` end of the range holding it, else the lowest fix above it; None when no fix is known.
    pub fn fixed_for(&self, ecosystem: Ecosystem, name: &str, version: &str) -> Option<String> {
        let mut later: Vec<&str> = Vec::new();
        for affected in self
            .affected
            .iter()
            .filter(|a| a.ecosystem == ecosystem.osv() && same_name(ecosystem, &a.name, name))
        {
            for events in &affected.ranges {
                let mut introduced: Option<&str> = None;
                for (kind, at) in events {
                    match kind.as_str() {
                        "introduced" => introduced = Some(at.as_str()),
                        "fixed" => {
                            if compare_versions(version, at) == Ordering::Less {
                                if introduced.is_some_and(|i| at_or_after(version, i)) {
                                    return Some(at.clone());
                                }
                                later.push(at.as_str());
                            }
                            introduced = None;
                        }
                        _ => {}
                    }
                }
            }
        }
        later
            .into_iter()
            .min_by(|a, b| compare_versions(a, b))
            .map(str::to_string)
    }
}
