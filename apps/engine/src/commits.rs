use std::collections::{BTreeMap, HashSet};

use commitscape_core::{role_of, AuthorId, ChangeKind, CommitKind, CommitMeta, Index, Oid, Role};
use commitscape_metrics::{report_offset, Mainline};
use commitscape_report::api::PersonRef;
use serde::{Deserialize, Serialize};

use crate::loaded::LoadedPack;
use crate::view::{kind_code, DAY};

const UNKNOWN_PERSON: f64 = 4_294_967_295.0;
const FILES_SHOWN: usize = 300;
const COMMIT_PAGE: usize = 50;
const COMMIT_PAGE_MAX: f64 = 200.0;
const HOUR: i64 = 3600;
const SAFE: i128 = (1 << 53) - 1;

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
pub struct CommitQuery {
    #[serde(default)]
    pub person: Option<f64>,
    #[serde(default)]
    pub kind: Option<f64>,
    #[serde(default)]
    pub from: Option<f64>,
    #[serde(default)]
    pub to: Option<f64>,
    #[serde(default)]
    pub since: Option<f64>,
    #[serde(default)]
    pub until: Option<f64>,
    #[serde(default)]
    pub weekday: Option<f64>,
    #[serde(default)]
    pub hour: Option<f64>,
    #[serde(default)]
    pub limit: Option<f64>,
    #[serde(default)]
    pub merges: Option<f64>,
    #[serde(default)]
    pub mainline: Option<f64>,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
}

const WORDS_MAX: usize = 12;

/// The words of a search, as the Site's `wordsOf` splits them: lowercased, split at whitespace, at most twelve.
pub fn words_of(q: Option<&str>) -> Vec<String> {
    q.unwrap_or_default()
        .to_lowercase()
        .split_whitespace()
        .take(WORDS_MAX)
        .map(str::to_string)
        .collect()
}

fn contains(text: &str, word: &str) -> bool {
    if text.is_ascii() && word.is_ascii() {
        let (t, w) = (text.as_bytes(), word.as_bytes());
        return w.is_empty() || t.windows(w.len()).any(|x| x.eq_ignore_ascii_case(w));
    }
    text.to_lowercase().contains(word)
}

struct Words {
    words: Vec<String>,
    people: Vec<HashSet<AuthorId>>,
    unknown: Vec<bool>,
    hashes: Vec<bool>,
}

/// Whether a word of a search can be the start of a commit's hash: 7 to 64 hex characters.
pub fn is_hash_start(word: &str) -> bool {
    (7..=64).contains(&word.len()) && word.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Words {
    fn of(held: &LoadedPack, q: Option<&str>) -> Words {
        let words = words_of(q);
        let index = &held.pack.index;
        let named: Vec<(AuthorId, String)> = index
            .authors
            .iter()
            .map(|(id, a)| {
                let login = held.person(id).login.unwrap_or_default();
                (id, format!("{} {login}", a.name).to_lowercase())
            })
            .collect();
        Words {
            people: words
                .iter()
                .map(|w| {
                    named
                        .iter()
                        .filter(|(_, n)| n.contains(w.as_str()))
                        .map(|(id, _)| *id)
                        .collect()
                })
                .collect(),
            unknown: words
                .iter()
                .map(|w| "someone unknown ".contains(w.as_str()))
                .collect(),
            hashes: words.iter().map(|w| is_hash_start(w)).collect(),
            words,
        }
    }

    fn keep(&self, index: &Index, c: &CommitMeta) -> bool {
        if self.words.is_empty() {
            return true;
        }
        let subject = index
            .subjects
            .get(c.subject())
            .map(String::from_utf8_lossy)
            .unwrap_or_default();
        let author = index.author_of(c);
        let hex = self.hashes.iter().any(|&h| h).then(|| c.id.to_hex());
        self.words.iter().enumerate().all(|(i, w)| {
            contains(&subject, w)
                || (self.hashes.get(i).copied().unwrap_or(false)
                    && hex.as_deref().is_some_and(|h| h.starts_with(w.as_str())))
                || match author {
                    Some(a) => self.people.get(i).is_some_and(|p| p.contains(&a)),
                    None => self.unknown.get(i).copied().unwrap_or(false),
                }
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Under {
    pub shas: Vec<String>,
    pub total: usize,
    pub next: Option<String>,
}

/// The Report clock's offset in seconds, worked out only when a query asks for days.
fn clock_of(held: &LoadedPack, q: &CommitQuery) -> i64 {
    if q.since.is_none() && q.until.is_none() {
        return 0;
    }
    let offset = report_offset(&held.pack.index, Mainline::of(&held.pack.mainline));
    i64::from(offset.unwrap_or(0)) * 60
}

fn keeps(index: &Index, q: &CommitQuery, c: &CommitMeta, on_mainline: bool, clock: i64) -> bool {
    let time = c.time + i64::from(c.author_delta);
    let local = time + i64::from(c.offset_minutes) * 60;
    let day = local.div_euclid(DAY);
    let landed = (c.time + clock).div_euclid(DAY);
    let person = index.author_of(c).map_or(-1.0, |p| f64::from(p.0));
    let tests = [
        q.person.is_none_or(|want| {
            if want == UNKNOWN_PERSON {
                person < 0.0
            } else {
                person == want
            }
        }),
        q.kind.is_none_or(|k| f64::from(kind_code(c)) == k),
        q.from.is_none_or(|f| time as f64 >= f),
        q.to.is_none_or(|t| time as f64 <= t),
        q.since.is_none_or(|s| landed as f64 >= s),
        q.until.is_none_or(|u| landed as f64 <= u),
        q.weekday.is_none_or(|w| ((day + 3) % 7) as f64 == w),
        q.hour
            .is_none_or(|h| (local % DAY).div_euclid(HOUR) as f64 == h),
        q.merges.is_none_or(|m| m != 0.0 || !c.is_merge()),
        q.mainline.is_none_or(|m| (m != 0.0) == on_mainline),
    ];
    tests.iter().all(|&t| t)
        && q.scope.as_deref().is_none_or(|want| {
            commitscape_core::scope_of(index.subject_of(c))
                .is_some_and(|s| s == want.to_lowercase())
        })
}

/// How many commits a page holds when `limit` asks for some: 50 unless a number, then 1 to 200.
pub fn page_limit(limit: Option<f64>) -> usize {
    match limit {
        Some(l) if l.is_finite() => l.floor().clamp(1.0, COMMIT_PAGE_MAX) as usize,
        _ => COMMIT_PAGE,
    }
}

fn base36(n: i64) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut left = n.unsigned_abs();
    let mut out = Vec::new();
    loop {
        out.push(DIGITS.get((left % 36) as usize).copied().unwrap_or(b'0'));
        left /= 36;
        if left == 0 {
            break;
        }
    }
    if n < 0 {
        out.push(b'-');
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// The cursor of the page after a commit: its time in base 36 and its sha.
pub fn after_commit(at: i64, sha: &str) -> String {
    format!("{}.{sha}", base36(at))
}

/// The commit a cursor from `after_commit` names, or None when it is not one.
pub fn after_of(cursor: &str) -> Option<(i64, String)> {
    let (at, sha) = cursor.split_once('.')?;
    let digits = at.strip_prefix('-').unwrap_or(at);
    let at_ok = (1..=12).contains(&digits.len())
        && digits
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'z'));
    let sha_ok = (40..=64).contains(&sha.len())
        && sha.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if !at_ok || !sha_ok || sha.len() % 2 != 0 {
        return None;
    }
    let mut n: i128 = 0;
    for b in digits.bytes() {
        let d = char::from(b).to_digit(36)?;
        n = n * 36 + i128::from(d);
    }
    if at.starts_with('-') {
        n = -n;
    }
    (n.abs() <= SAFE).then(|| (n as i64, sha.to_string()))
}

fn unbase64url(text: &str) -> Option<Vec<u8>> {
    let body = text.trim_end_matches('=');
    if body.contains('=') || body.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(body.len() * 3 / 4);
    let mut bits = 0u32;
    let mut held = 0u32;
    for b in body.bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => return None,
        };
        bits = (bits << 6) | u32::from(v);
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push((bits >> held) as u8);
            bits &= (1 << held) - 1;
        }
    }
    Some(out)
}

/// The position a cursor of seq numbers stands for, or None when there is none or it is not one.
pub fn seq_of(cursor: Option<&str>) -> Option<usize> {
    let cursor = cursor.filter(|c| !c.is_empty())?;
    let bytes = unbase64url(cursor)?;
    let text = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    let digits = (1..=10).contains(&text.len()) && text.iter().all(u8::is_ascii_digit);
    if !digits {
        return None;
    }
    std::str::from_utf8(text).ok()?.parse().ok()
}

fn oid_of(sha: &str) -> Option<Oid> {
    let hex = sha.len() == 40 && sha.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if hex {
        Oid::from_hex(sha)
    } else {
        None
    }
}

type Found<'a> = (usize, &'a CommitMeta);

fn found_under<'a>(
    held: &'a LoadedPack,
    path: &str,
    query: &CommitQuery,
    said: Option<&[String]>,
) -> Vec<Found<'a>> {
    let index = &held.pack.index;
    let said: Option<HashSet<Oid>> = said.map(|s| s.iter().filter_map(|x| oid_of(x)).collect());
    let words = Words::of(
        held,
        if said.is_some() {
            None
        } else {
            query.q.as_deref()
        },
    );
    let mainline = Mainline::of(&held.pack.mainline);
    let clock = clock_of(held, query);
    held.under(path)
        .iter()
        .filter_map(|&at| Some((at as usize, index.commits.get(at as usize)?)))
        .filter(|&(at, c)| {
            keeps(index, query, c, mainline.holds(at), clock) && words.keep(index, c)
        })
        .filter(|(_, c)| said.as_ref().is_none_or(|s| s.contains(&c.id)))
        .collect()
}

fn found_all<'a>(held: &'a LoadedPack, query: &CommitQuery) -> Vec<Found<'a>> {
    let index = &held.pack.index;
    let words = Words::of(held, query.q.as_deref());
    let mainline = Mainline::of(&held.pack.mainline);
    let clock = clock_of(held, query);
    index
        .commits
        .iter()
        .enumerate()
        .rev()
        .filter(|&(at, c)| {
            keeps(index, query, c, mainline.holds(at), clock) && words.keep(index, c)
        })
        .collect()
}

/// One page of the commits under a path, as the Site's `pageUnder` picked them before it read their rows: the commits that match the query and, when given, are among the commits whose words matched (`said`), newest first, from the cursor on, with how many matched and the cursor of the next page.
pub fn under(
    held: &LoadedPack,
    path: &str,
    query: &CommitQuery,
    cursor: Option<&str>,
    said: Option<&[String]>,
) -> Under {
    named(&found_under(held, path, query, said), query, cursor)
}

/// One page of every commit that matches the query, words and all, on the default branch or off it when `mainline` asks (every commit counts as on it when no Mainline is known), newest first, from the cursor on, with how many matched and the cursor of the next page, as the Site's Commit List finds them in Postgres.
pub fn search(held: &LoadedPack, query: &CommitQuery, cursor: Option<&str>) -> Under {
    named(&found_all(held, query), query, cursor)
}

fn named(matched: &[Found<'_>], query: &CommitQuery, cursor: Option<&str>) -> Under {
    let (shown, next) = paged(matched, query, cursor);
    Under {
        shas: shown.iter().map(|(_, c)| c.id.to_hex()).collect(),
        total: matched.len(),
        next,
    }
}

fn paged<'m, 'a>(
    matched: &'m [Found<'a>],
    query: &CommitQuery,
    cursor: Option<&str>,
) -> (&'m [Found<'a>], Option<String>) {
    let limit = page_limit(query.limit);
    let start = match cursor.and_then(after_of) {
        Some((at, sha)) => matched.partition_point(|(_, c)| {
            !(c.time < at || (c.time == at && c.id.to_hex().as_str() < sha.as_str()))
        }),
        None => seq_of(cursor).unwrap_or(0),
    }
    .min(matched.len());
    let end = start.saturating_add(limit).min(matched.len());
    let shown = matched.get(start..end).unwrap_or_default();
    let next = match shown.last() {
        Some((_, last)) if end < matched.len() => Some(after_commit(last.time, &last.id.to_hex())),
        _ => None,
    };
    (shown, next)
}

fn person_ref(held: &LoadedPack, c: &CommitMeta) -> Option<PersonRef> {
    held.pack.index.author_of(c).map(|a| held.person(a))
}

fn lines(held: &LoadedPack, c: &CommitMeta) -> Option<(u32, u32)> {
    if !held.pack.lines_mainline {
        return None;
    }
    let changes = held.pack.index.changes_of(c);
    let mut counted = changes.is_empty();
    let mut sum = (0u32, 0u32);
    for l in changes.iter().filter_map(|ch| ch.lines()) {
        sum = (
            sum.0.saturating_add(l.added),
            sum.1.saturating_add(l.removed),
        );
        counted = true;
    }
    counted.then_some(sum)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRow {
    pub sha: String,
    pub at: i64,
    pub landed: i64,
    pub offset: i16,
    pub person_id: u32,
    pub subject: String,
    pub kind: u8,
    pub merge: bool,
    pub mainline: bool,
    pub files: usize,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub scope: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CommitPage {
    pub lines: bool,
    pub kinds: Vec<&'static str>,
    pub all: usize,
    pub people: BTreeMap<u32, PersonRef>,
    pub rows: Vec<CommitRow>,
    pub next: Option<String>,
    pub total: usize,
}

/// One page of the Commit List worked out from the pack alone, under a path when one is given: the rows `search` and `under` only name, with who made them, for a Copy, whose commits are no longer rows in Postgres.
pub fn page(
    held: &LoadedPack,
    path: Option<&str>,
    query: &CommitQuery,
    cursor: Option<&str>,
) -> CommitPage {
    let index = &held.pack.index;
    let mainline = Mainline::of(&held.pack.mainline);
    let matched = match path {
        Some(p) => found_under(held, p, query, None),
        None => found_all(held, query),
    };
    let (shown, next) = paged(&matched, query, cursor);
    let mut people = BTreeMap::new();
    let rows = shown
        .iter()
        .map(|&(at, c)| {
            let who = person_ref(held, c).unwrap_or(PersonRef {
                id: u32::MAX,
                name: "someone unknown".to_string(),
                colour: None,
                login: None,
            });
            let person_id = who.id;
            people.entry(person_id).or_insert(who);
            let counted = lines(held, c);
            CommitRow {
                sha: c.id.to_hex(),
                at: c.time + i64::from(c.author_delta),
                landed: c.time,
                offset: c.offset_minutes,
                person_id,
                subject: index.subject_of(c).to_string(),
                kind: kind_code(c),
                merge: c.is_merge(),
                mainline: mainline.holds(at),
                files: index.changes_of(c).len(),
                added: counted.map(|l| l.0),
                removed: counted.map(|l| l.1),
                scope: commitscape_core::scope_of(index.subject_of(c)),
            }
        })
        .collect();
    CommitPage {
        lines: held.pack.lines_mainline,
        kinds: CommitKind::EVERY.iter().map(|k| k.label()).collect(),
        all: index.commits.len(),
        people,
        rows,
        next,
        total: matched.len(),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CommitFile {
    pub path: String,
    pub role: &'static str,
    pub change: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub sha: String,
    pub at: i64,
    pub offset: i16,
    pub person: Option<PersonRef>,
    pub subject: String,
    pub kind: &'static str,
    pub scope: Option<String>,
    pub merge: bool,
    pub mainline: bool,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub files: Vec<CommitFile>,
    pub files_total: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct One {
    pub commit: Option<Commit>,
    pub ambiguous: bool,
}

/// The commit whose sha starts with 7 to 64 hex characters: who made it, its lines and its first 300 files with their Role and how each changed; none and `ambiguous` when the start names more than one.
pub fn one(held: &LoadedPack, start: &str) -> One {
    let start = start.to_ascii_lowercase();
    if !is_hash_start(&start) {
        return One::default();
    }
    let index = &held.pack.index;
    let mut found = index
        .commits
        .iter()
        .enumerate()
        .filter(|(_, c)| c.id.to_hex().starts_with(&start));
    let Some((at, c)) = found.next() else {
        return One::default();
    };
    if found.next().is_some() {
        return One {
            commit: None,
            ambiguous: true,
        };
    }
    let counted = lines(held, c);
    let changes = index.changes_of(c);
    One {
        ambiguous: false,
        commit: Some(Commit {
            sha: c.id.to_hex(),
            at: c.time + i64::from(c.author_delta),
            offset: c.offset_minutes,
            person: person_ref(held, c),
            subject: index.subject_of(c).to_string(),
            kind: c.kind.label(),
            scope: commitscape_core::scope_of(index.subject_of(c)),
            merge: c.is_merge(),
            mainline: Mainline::of(&held.pack.mainline).holds(at),
            added: counted.map(|l| l.0),
            removed: counted.map(|l| l.1),
            files: changes
                .iter()
                .take(FILES_SHOWN)
                .map(|ch| {
                    let path = held.view().path(ch.file).to_string();
                    CommitFile {
                        role: match role_of(path.as_bytes()) {
                            Role::Code => "code",
                            Role::Dependencies => "dependencies",
                            Role::Test => "test",
                            Role::Docs => "docs",
                            Role::Ci => "ci",
                        },
                        path,
                        change: match ch.kind {
                            ChangeKind::Added => "added",
                            ChangeKind::Modified => "modified",
                            ChangeKind::Deleted => "deleted",
                            ChangeKind::Renamed => "renamed",
                        },
                    }
                })
                .collect(),
            files_total: changes.len(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursors_read_as_the_site_writes_them() {
        let sha = "ab".repeat(20);
        assert_eq!(
            after_of(&after_commit(1_700_000_000, &sha)),
            Some((1_700_000_000, sha.clone()))
        );
        assert_eq!(after_of(&after_commit(-75, &sha)), Some((-75, sha.clone())));
        assert_eq!(after_commit(-75, "x"), "-23.x");
        assert_eq!(after_of(&format!("zzzzzzzzzzzz.{sha}")), None);
        assert_eq!(after_of(&format!("1.{}", "a".repeat(41))), None);
        assert_eq!(after_of("1.xyz"), None);
        assert_eq!(seq_of(Some("MTI")), Some(12));
        assert_eq!(seq_of(Some("MTI=")), Some(12));
        assert_eq!(seq_of(Some("77u_MTI")), Some(12));
        assert_eq!(seq_of(Some("77u/MTI")), None);
        assert_eq!(seq_of(Some("77u_")), None);
        assert_eq!(seq_of(Some("eA")), None);
        assert_eq!(seq_of(Some("")), None);
        assert_eq!(seq_of(None), None);
    }

    #[test]
    fn a_hash_start_is_seven_to_sixty_four_hex_characters() {
        assert!(is_hash_start("abc1234"));
        assert!(is_hash_start(&"f".repeat(64)));
        assert!(!is_hash_start("abc123"));
        assert!(!is_hash_start("abc123g"));
        assert!(!is_hash_start(&"a".repeat(65)));
    }

    #[test]
    fn a_page_holds_one_to_two_hundred() {
        assert_eq!(page_limit(None), 50);
        assert_eq!(page_limit(Some(f64::NAN)), 50);
        assert_eq!(page_limit(Some(0.0)), 1);
        assert_eq!(page_limit(Some(7.9)), 7);
        assert_eq!(page_limit(Some(1000.0)), 200);
    }
}
