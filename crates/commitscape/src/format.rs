pub fn grouped(n: u64) -> String {
    let digits = n.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

pub fn days(n: i64) -> String {
    match n {
        ..=0 => "today".to_string(),
        1 => "1 day".to_string(),
        2..=13 => format!("{n} days"),
        14..=59 => format!("{} weeks", n / 7),
        60..=729 => format!("{} months", n / 30),
        _ => format!("{} years", n / 365),
    }
}

pub fn ago(n: i64) -> String {
    if n <= 0 {
        "today".to_string()
    } else {
        format!("{} ago", days(n))
    }
}

/// How a command prints what it found.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Format {
    Table,
    Json,
    Markdown,
}

/// The format asked for: `--json` is short for `--format json`.
pub fn chosen(format: Format, json: bool) -> Format {
    if json {
        Format::Json
    } else {
        format
    }
}

const MOST_COLUMNS: usize = 10;

const MOST_LISTED: usize = 20;

fn number_text(n: &serde_json::Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    let text = format!("{f:.3}");
    text.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn named(map: &serde_json::Map<String, serde_json::Value>) -> Option<String> {
    [
        "name", "path", "folder", "login", "quarter", "word", "kind", "scope",
    ]
    .iter()
    .find_map(|k| map.get(*k).and_then(serde_json::Value::as_str))
    .map(str::to_string)
}

fn cell(value: &serde_json::Value) -> Option<String> {
    use serde_json::Value;
    match value {
        Value::Null => Some("-".to_string()),
        Value::Bool(b) => Some(if *b { "yes" } else { "no" }.to_string()),
        Value::Number(n) => Some(number_text(n)),
        Value::String(s) => Some(s.replace('\n', " ")),
        Value::Object(map) => named(map),
        Value::Array(items) => {
            let cells: Vec<String> = items.iter().filter_map(cell).collect();
            (cells.len() == items.len() && cells.len() <= MOST_LISTED).then(|| cells.join(", "))
        }
    }
}

struct Rendered {
    facts: Vec<(String, String)>,
    tables: Vec<(String, Vec<String>, Vec<Vec<String>>)>,
}

fn table_of(
    name: String,
    rows: &[serde_json::Value],
    lists: Option<&serde_json::Value>,
) -> (String, Vec<String>, Vec<Vec<String>>) {
    let mut columns: Vec<String> = Vec::new();
    for row in rows.iter().take(20) {
        if let Some(map) = row.as_object() {
            for (k, v) in map {
                if columns.len() < MOST_COLUMNS && !columns.contains(k) && cell(v).is_some() {
                    columns.push(k.clone());
                }
            }
        }
    }
    let body: Vec<Vec<String>> = rows
        .iter()
        .map(|row| {
            columns
                .iter()
                .map(|c| row.get(c).and_then(cell).unwrap_or_default())
                .collect()
        })
        .collect();
    let page = lists.and_then(|l| l.get(&name));
    let total = page
        .and_then(|p| p.get("total"))
        .and_then(serde_json::Value::as_u64);
    let heading = match total {
        Some(t) if t as usize != rows.len() => format!("{name} ({} of {})", rows.len(), t),
        _ => format!("{name} ({})", rows.len()),
    };
    (heading, columns, body)
}

fn rendered(value: &serde_json::Value) -> Rendered {
    use serde_json::Value;
    let mut out = Rendered {
        facts: Vec::new(),
        tables: Vec::new(),
    };
    let Some(map) = value.as_object() else {
        if let Value::Array(rows) = value {
            out.tables.push(table_of("rows".to_string(), rows, None));
        } else {
            out.facts
                .push(("value".to_string(), cell(value).unwrap_or_default()));
        }
        return out;
    };
    let lists = map.get("lists");
    for (k, v) in map {
        if k == "lists" {
            continue;
        }
        match v {
            Value::Array(rows) if rows.iter().any(Value::is_object) => {
                out.tables.push(table_of(k.clone(), rows, lists));
            }
            Value::Object(inner) => {
                for (ik, iv) in inner {
                    match iv {
                        Value::Array(rows) if rows.iter().any(Value::is_object) => {
                            out.tables.push(table_of(format!("{k}.{ik}"), rows, None));
                        }
                        Value::Object(deeper) if named(deeper).is_none() => {
                            for (dk, dv) in deeper {
                                if let Some(c) = cell(dv) {
                                    out.facts.push((format!("{k}.{ik}.{dk}"), c));
                                }
                            }
                        }
                        _ => {
                            if let Some(c) = cell(iv) {
                                out.facts.push((format!("{k}.{ik}"), c));
                            }
                        }
                    }
                }
            }
            _ => {
                if let Some(c) = cell(v) {
                    out.facts.push((k.clone(), c));
                }
            }
        }
    }
    out
}

fn numeric(text: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '.' | '-' | ','))
        && text.chars().any(|c| c.is_ascii_digit())
}

fn text_table(columns: &[String], rows: &[Vec<String>]) -> String {
    let widths: Vec<usize> = columns
        .iter()
        .enumerate()
        .map(|(i, c)| {
            rows.iter()
                .filter_map(|r| r.get(i))
                .map(|s| s.chars().count())
                .chain([c.chars().count()])
                .max()
                .unwrap_or(0)
                .min(60)
        })
        .collect();
    let line = |cells: &[String]| {
        let parts: Vec<String> = cells
            .iter()
            .zip(&widths)
            .map(|(c, &w)| {
                let c: String = c.chars().take(w).collect();
                if numeric(&c) {
                    format!("{c:>w$}")
                } else {
                    format!("{c:<w$}")
                }
            })
            .collect();
        format!("  {}\n", parts.join("  ").trim_end())
    };
    let heads: Vec<String> = columns.iter().map(|c| c.to_uppercase()).collect();
    let mut out = line(&heads);
    for r in rows {
        out.push_str(&line(r));
    }
    out
}

fn escaped(text: &str) -> String {
    text.replace('|', "\\|")
}

fn markdown_table(columns: &[String], rows: &[Vec<String>]) -> String {
    let mut out = format!("| {} |\n", columns.join(" | "));
    out.push_str(&format!("|{}\n", "---|".repeat(columns.len())));
    for r in rows {
        let cells: Vec<String> = r.iter().map(String::as_str).map(escaped).collect();
        out.push_str(&format!("| {} |\n", cells.join(" | ")));
    }
    out
}

/// Prints any answer in a format: JSON as it is, or its single values and then each of its lists as a table, as plain text or Markdown.
pub fn render(value: &serde_json::Value, format: Format, title: &str) -> String {
    if format == Format::Json {
        let mut s = serde_json::to_string_pretty(value).unwrap_or_default();
        s.push('\n');
        return s;
    }
    let r = rendered(value);
    let markdown = format == Format::Markdown;
    let mut out = if markdown {
        format!("## {title}\n\n")
    } else {
        format!("{title}\n\n")
    };
    if !r.facts.is_empty() {
        let columns = ["field".to_string(), "value".to_string()];
        let rows: Vec<Vec<String>> = r
            .facts
            .iter()
            .map(|(k, v)| vec![k.clone(), v.clone()])
            .collect();
        if markdown {
            out.push_str(&markdown_table(&columns, &rows));
        } else {
            for (k, v) in &r.facts {
                out.push_str(&format!("  {k}: {v}\n"));
            }
        }
        out.push('\n');
    }
    for (heading, columns, rows) in &r.tables {
        if markdown {
            out.push_str(&format!("### {heading}\n\n"));
        } else {
            out.push_str(&format!("{heading}\n"));
        }
        if rows.is_empty() || columns.is_empty() {
            out.push_str(if markdown { "None.\n\n" } else { "  none\n\n" });
            continue;
        }
        if markdown {
            out.push_str(&markdown_table(columns, rows));
        } else {
            out.push_str(&text_table(columns, rows));
        }
        out.push('\n');
    }
    out
}

/// Prints the lines of a table as Markdown: inside a fenced block, so its columns stay lined up.
pub fn fenced(text: &str, title: &str) -> String {
    format!("## {title}\n\n```text\n{}\n```\n", text.trim_end())
}

fn csv_text(value: &serde_json::Value) -> String {
    use serde_json::Value;
    match value {
        Value::Null => String::new(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => match n.as_f64() {
            Some(f) if n.is_f64() && f.fract() == 0.0 && f.abs() < 1e21 => format!("{f:.0}"),
            _ => n.to_string(),
        },
        Value::String(s) => s.clone(),
        Value::Array(_) | Value::Object(_) => serde_json::to_string(value).unwrap_or_default(),
    }
}

fn csv_cell(value: &serde_json::Value) -> String {
    use serde_json::Value;
    let text = match value {
        Value::Null => return String::new(),
        Value::Array(items) if items.iter().all(|i| !i.is_object() && !i.is_array()) => {
            items.iter().map(csv_text).collect::<Vec<_>>().join(";")
        }
        Value::String(s) if s.starts_with(['=', '+', '@', '\t', '\r']) => format!("'{s}"),
        other => csv_text(other),
    };
    if text.contains(['"', ',', '\r', '\n']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

fn flat(value: &serde_json::Value, at: &str, out: &mut Vec<(String, serde_json::Value)>) {
    match value.as_object() {
        Some(map) if map.is_empty() => out.push((at.to_string(), "".into())),
        Some(map) => {
            for (k, v) in map {
                let key = if at.is_empty() {
                    k.clone()
                } else {
                    format!("{at}.{k}")
                };
                flat(v, &key, out);
            }
        }
        None => out.push((at.to_string(), value.clone())),
    }
}

/// One list of an answer as CSV, as the Site sends it with format=csv: a header of every field (nested ones dotted) and a row per item. Names the answer's lists when it has no such list.
pub fn csv_of(path: &str, value: &serde_json::Value, list: Option<&str>) -> anyhow::Result<String> {
    let names: Vec<&str> = commitscape_report::lists::lists_of(path)
        .iter()
        .map(|l| l.name)
        .collect();
    let name = list.or_else(|| names.first().copied());
    let rows = name.and_then(|n| value.get(n)).and_then(|v| v.as_array());
    let Some(rows) = rows else {
        let which = if names.is_empty() {
            "It has no list to put in rows; ask for it as JSON.".to_string()
        } else {
            format!("Ask for one of its lists: {}.", names.join(", "))
        };
        let called = name.map(|n| format!(" called {n}")).unwrap_or_default();
        anyhow::bail!("This answer has no list{called} to send as CSV. {which}");
    };
    let flats: Vec<Vec<(String, serde_json::Value)>> = rows
        .iter()
        .map(|r| {
            let mut out = Vec::new();
            flat(r, "", &mut out);
            out
        })
        .collect();
    let mut columns: Vec<&str> = Vec::new();
    for f in &flats {
        for (k, _) in f {
            if !columns.contains(&k.as_str()) {
                columns.push(k);
            }
        }
    }
    let header: Vec<String> = columns
        .iter()
        .map(|c| {
            csv_cell(&serde_json::Value::from(if c.is_empty() {
                "value"
            } else {
                *c
            }))
        })
        .collect();
    let mut lines = vec![header.join(",")];
    for f in &flats {
        let cells: Vec<String> = columns
            .iter()
            .map(|c| {
                f.iter()
                    .find(|(k, _)| k == c)
                    .map(|(_, v)| csv_cell(v))
                    .unwrap_or_default()
            })
            .collect();
        lines.push(cells.join(","));
    }
    Ok(format!("{}\r\n", lines.join("\r\n")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_is_written_as_the_site_writes_it() {
        let value = serde_json::json!({
            "hotspots": [
                { "path": "a,b.rs", "churn": 3, "owner": { "name": "Ann", "id": 1 }, "tags": ["x", null, 2], "share": 1.0 },
                { "path": "=sum", "churn": 1, "owner": null, "extra": {} },
            ],
        });
        assert_eq!(
            csv_of("/api/risk", &value, None).expect("a list"),
            "path,churn,owner.name,owner.id,tags,share,owner,extra\r\n\
             \"a,b.rs\",3,Ann,1,x;;2,1,,\r\n\
             '=sum,1,,,,,,\r\n"
        );
        let refused = csv_of("/api/risk", &value, Some("nothing")).expect_err("no such list");
        assert!(
            refused
                .to_string()
                .contains("Ask for one of its lists: hotspots"),
            "{refused}"
        );
    }
}
