use std::collections::{BTreeMap, HashMap, HashSet};

use commitscape_core::{AuthorId, CommitFlags, CommitKind, CommitMeta, FileId, Oid};
use serde::Serialize;

use super::{Asked, Input};
use crate::api::{kinds_read, Classified, KindCount, PersonCommits, PersonRef, ScopeCount};
use crate::lists::Lists;
use crate::presence::{Lasts, Presence};

pub const LIST_PATH: &str = "/api/releases";

pub const PATH: &str = "/api/release";

pub const HEAD: &str = "HEAD";

pub const WRITTEN: usize = 20;

pub const AREA_DEPTH: usize = 2;

pub const NOTE_LINES: usize = 200;

pub const SHORT_SHA: usize = 7;

pub const OTHER_TAGS: &str = "\u{0}other";

const TAG_SEPARATORS: &[u8] = b"-_/@.";

const REACHABLE: u8 = 8;

const MARKDOWN_SPECIAL: &[char] = &['\\', '*', '_', '<', '[', ']', '~'];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Releases {
    pub tags: Vec<ReleaseRow>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseRow {
    pub name: String,
    pub time: i64,
    pub commit: String,
    pub version: bool,
    pub mainline: bool,
    pub base: Option<String>,
    pub commits: u32,
    pub people: u32,
    pub first_time: u32,
    pub why_empty: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseReport {
    pub tag: String,
    pub base: Option<String>,
    pub tag_time: i64,
    pub base_time: Option<i64>,
    pub commits: u32,
    pub merges: u32,
    pub people: Vec<ReleasePerson>,
    pub bots: Vec<PersonCommits>,
    pub areas: Vec<ReleaseArea>,
    pub kinds: Vec<KindCount>,
    pub classified: Classified,
    pub scopes: Vec<ScopeCount>,
    pub scopes_total: u32,
    pub scoped_commits: u32,
    pub files: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub thanks: String,
    pub notes: String,
    pub notes_lines: u32,
    pub notes_left: u32,
    pub notes_by: NotesBy,
    pub why_empty: Option<String>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum NotesBy {
    Kind,
    Scope,
    Area,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleasePerson {
    pub person: PersonRef,
    pub commits: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub first_time: bool,
    pub state: Presence,
    pub last_commit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseArea {
    pub folder: String,
    pub commits: u32,
    pub files: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagFamily {
    pub key: String,
    pub sep: String,
}

/// The family a tag belongs to, as `tagFamilyOf` in `packages/data` names it: the name before its version (`ignore-0.4.33` is of `ignore`, `v19.1.0` of the empty family, `status` of `OTHER_TAGS`), and the separator that followed it.
pub fn tag_family_of(name: &str) -> TagFamily {
    let b = name.as_bytes();
    let n = b.len();
    let mut run_end = vec![n; n + 1];
    for i in (0..n).rev() {
        let digit = b.get(i).is_some_and(u8::is_ascii_digit);
        let next = run_end.get(i + 1).copied().unwrap_or(n);
        if let Some(slot) = run_end.get_mut(i) {
            *slot = if digit { next } else { i };
        }
    }
    let digit_at = |i: usize| b.get(i).is_some_and(u8::is_ascii_digit);
    let version_at = |i: usize| {
        let j = if b.get(i) == Some(&b'v') { i + 1 } else { i };
        if !digit_at(j) {
            return false;
        }
        let end = run_end.get(j).copied().unwrap_or(n);
        b.get(end) == Some(&b'.') && digit_at(end + 1)
    };
    let before = |k: usize| name.get(..k).unwrap_or_default().to_string();
    for k in 0..n {
        let at = b.get(k).copied().unwrap_or_default();
        if TAG_SEPARATORS.contains(&at) && version_at(k + 1) {
            return TagFamily {
                key: before(k),
                sep: char::from(at).to_string(),
            };
        }
        if version_at(k) {
            return TagFamily {
                key: before(k),
                sep: String::new(),
            };
        }
    }
    TagFamily {
        key: OTHER_TAGS.to_string(),
        sep: String::new(),
    }
}

struct Tag<'a> {
    name: &'a str,
    commit: String,
    arrival: Option<i64>,
    time: i64,
    family: String,
    version: bool,
}

impl Tag<'_> {
    fn on_mainline(&self) -> bool {
        self.arrival.is_some()
    }
}

struct Releasing<'i, 'a> {
    input: &'i Input<'a>,
    tags: Vec<Tag<'i>>,
    head: Option<Tag<'i>>,
    order: Vec<(i64, usize)>,
    first: HashMap<AuthorId, i64>,
}

impl<'i, 'a> Releasing<'i, 'a> {
    fn of(input: &'i Input<'a>) -> Releasing<'i, 'a> {
        let index = input.index;
        let wanted: Vec<(&'i str, Option<Oid>)> = input
            .release_commits
            .iter()
            .map(|(name, hex)| (name.as_str(), Oid::from_hex(hex)))
            .collect();
        let mut places: HashMap<Oid, usize> = wanted
            .iter()
            .filter_map(|(_, id)| *id)
            .chain(index.head_commit)
            .map(|id| (id, usize::MAX))
            .collect();
        let mut order = Vec::new();
        for (i, c) in index.commits.iter().enumerate() {
            if let Some(slot) = places.get_mut(&c.id) {
                *slot = i;
            }
            if let Some(arrival) = arrival_of(input, i) {
                order.push((arrival, i));
            }
        }
        order.sort_unstable();
        let tag = |name: &'i str, id: Option<Oid>| {
            let at = id
                .and_then(|id| places.get(&id).copied())
                .filter(|&i| i != usize::MAX);
            Tag {
                name,
                commit: id.map(Oid::to_hex).unwrap_or_default(),
                arrival: at.and_then(|i| arrival_of(input, i)),
                time: at.and_then(|i| index.commits.get(i)).map_or(0, |c| c.time),
                family: tag_family_of(name).key,
                version: commitscape_core::is_release(name),
            }
        };
        let tags = wanted.iter().map(|&(name, id)| tag(name, id)).collect();
        let head = index.head_commit.map(|id| tag(HEAD, Some(id)));
        let mut first: HashMap<AuthorId, i64> = HashMap::new();
        for &(arrival, i) in &order {
            let Some(c) = index.commits.get(i) else {
                continue;
            };
            if c.is_merge() {
                continue;
            }
            if let Some(id) = person_of(input, c) {
                first.entry(id).or_insert(arrival);
            }
        }
        Releasing {
            input,
            tags,
            head,
            order,
            first,
        }
    }

    fn named(&self, name: &str) -> Option<&Tag<'i>> {
        if name == HEAD {
            return self.head.as_ref();
        }
        self.tags.iter().find(|t| t.name == name)
    }

    fn default_base(&self, tag: &Tag<'_>) -> Option<&Tag<'i>> {
        let arrival = tag.arrival?;
        let family = if tag.name != HEAD {
            Some(tag.family.as_str())
        } else if self.tags.iter().any(|t| t.family.is_empty()) {
            Some("")
        } else {
            None
        };
        self.tags
            .iter()
            .filter(|t| t.version && t.family != OTHER_TAGS && family.is_none_or(|f| t.family == f))
            .filter(|t| t.arrival.is_some_and(|a| a < arrival))
            .max_by(|x, y| {
                x.arrival
                    .cmp(&y.arrival)
                    .then(x.time.cmp(&y.time))
                    .then(x.name.cmp(y.name))
            })
    }

    fn range(&self, base: Option<&Tag<'_>>, tag: &Tag<'_>) -> &[(i64, usize)] {
        let Some(to) = tag.arrival else {
            return &[];
        };
        let from = base.and_then(|b| b.arrival);
        let start = from.map_or(0, |f| self.order.partition_point(|&(a, _)| a <= f));
        let end = self.order.partition_point(|&(a, _)| a <= to);
        self.order.get(start..end.max(start)).unwrap_or(&[])
    }

    fn commits(&self, range: &[(i64, usize)]) -> Vec<(usize, &'i CommitMeta)> {
        range
            .iter()
            .filter_map(|&(_, i)| self.input.index.commits.get(i).map(|c| (i, c)))
            .collect()
    }

    fn row(&self, tag: &Tag<'_>) -> ReleaseRow {
        let base = self.default_base(tag);
        let mut commits = 0;
        let mut people: HashSet<AuthorId> = HashSet::new();
        if tag.on_mainline() {
            for (_, c) in self.commits(self.range(base, tag)) {
                if c.is_merge() {
                    continue;
                }
                commits += 1;
                if let Some(id) = person_of(self.input, c) {
                    people.insert(id);
                }
            }
        }
        let first_time = people
            .iter()
            .filter(|id| self.is_first(id, base, tag))
            .count();
        ReleaseRow {
            name: tag.name.to_string(),
            time: tag.time,
            commit: tag.commit.clone(),
            version: tag.version,
            mainline: tag.on_mainline(),
            base: base.map(|b| b.name.to_string()),
            commits,
            people: people.len() as u32,
            first_time: first_time as u32,
            why_empty: why_empty(tag, base, commits),
        }
    }

    fn is_first(&self, id: &AuthorId, base: Option<&Tag<'_>>, tag: &Tag<'_>) -> bool {
        let Some(&first) = self.first.get(id) else {
            return false;
        };
        let after = base.and_then(|b| b.arrival).is_none_or(|f| first > f);
        after && tag.arrival.is_some_and(|t| first <= t)
    }

    fn newest(&self) -> Vec<&Tag<'i>> {
        let mut tags: Vec<&Tag<'i>> = self.tags.iter().collect();
        tags.sort_by(|x, y| y.time.cmp(&x.time).then(y.name.cmp(x.name)));
        tags
    }
}

fn why_empty(tag: &Tag<'_>, base: Option<&Tag<'_>>, commits: u32) -> Option<String> {
    if !tag.on_mainline() {
        return Some(format!(
            "{} is not on the default branch, so it has no Release range",
            tag.name
        ));
    }
    (commits == 0).then(|| match base {
        Some(b) => format!(
            "no commit reached the default branch between {} and {}",
            b.name, tag.name
        ),
        None => format!("no commit reached the default branch up to {}", tag.name),
    })
}

fn arrival_of(input: &Input<'_>, at: usize) -> Option<i64> {
    let bits = input.mainline.get(at).copied().unwrap_or(0);
    if bits & REACHABLE == 0 {
        return None;
    }
    input.arrival.get(at).copied().flatten()
}

fn person_of(input: &Input<'_>, c: &CommitMeta) -> Option<AuthorId> {
    input
        .index
        .author_of(c)
        .filter(|&id| !input.index.authors.is_bot(id))
}

#[derive(Default, Clone, Copy)]
struct Lines {
    added: u64,
    removed: u64,
    seen: bool,
}

impl Lines {
    fn add(&mut self, other: Lines) {
        self.added += other.added;
        self.removed += other.removed;
        self.seen |= other.seen;
    }

    fn of(delta: commitscape_core::LineDelta) -> Lines {
        Lines {
            added: u64::from(delta.added),
            removed: u64::from(delta.removed),
            seen: true,
        }
    }

    fn known(self, counted: bool) -> (Option<u64>, Option<u64>) {
        if counted && self.seen {
            (Some(self.added), Some(self.removed))
        } else {
            (None, None)
        }
    }
}

fn lines_of(index: &commitscape_core::Index, c: &CommitMeta) -> Lines {
    let mut out = Lines::default();
    for ch in index.changes_of(c) {
        if let Some(d) = ch.lines() {
            out.add(Lines::of(d));
        }
    }
    out
}

/// The folder a file counts under among a release's areas: the folder two levels deep (`src/parser/`), or the file's own folder when it is shallower, empty for the root.
pub fn area_of(path: &[u8]) -> String {
    let parts: Vec<&[u8]> = path.split(|&b| b == b'/').collect();
    let depth = parts.len().saturating_sub(1).min(AREA_DEPTH);
    let mut out = String::new();
    for part in parts.iter().take(depth) {
        out.push_str(&String::from_utf8_lossy(part));
        out.push('/');
    }
    out
}

/// Names joined as a sentence lists them: `a`, `a and b`, `a, b and c`.
fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

fn called(person: &PersonRef) -> String {
    match &person.login {
        Some(login) => format!("@{login}"),
        None => escaped(&person.name),
    }
}

fn escape_into(out: &mut String, text: &str) {
    for ch in text.chars() {
        if MARKDOWN_SPECIAL.contains(&ch) {
            out.push('\\');
        }
        out.push(ch);
    }
}

fn closing_ticks(text: &str, ticks: usize) -> Option<usize> {
    let mut at = 0;
    while let Some(found) = text.get(at..)?.find('`') {
        let start = at + found;
        let run = text.get(start..)?.len() - text.get(start..)?.trim_start_matches('`').len();
        if run == ticks {
            return Some(start);
        }
        at = start + run;
    }
    None
}

/// Text as Markdown shows it literally, so a commit subject or a name cannot add HTML, links or emphasis to release notes; code spans are kept as they are.
pub fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('`') {
        let (plain, tail) = rest.split_at(at);
        escape_into(&mut out, plain);
        let ticks = tail.len() - tail.trim_start_matches('`').len();
        let after = tail.get(ticks..).unwrap_or_default();
        match closing_ticks(after, ticks) {
            Some(end) => {
                let span = ticks + end + ticks;
                out.push_str(tail.get(..span).unwrap_or_default());
                rest = tail.get(span..).unwrap_or_default();
            }
            None => {
                out.push_str(tail.get(..ticks).unwrap_or_default());
                rest = after;
            }
        }
    }
    escape_into(&mut out, rest);
    out
}

/// The thank-you sentence for a release's people, most commits first, welcoming those contributing for the first time (all of them at once when every one is).
pub fn thanks_of(people: &[ReleasePerson]) -> String {
    if people.is_empty() {
        return String::new();
    }
    let all: Vec<String> = people.iter().map(|p| called(&p.person)).collect();
    let new: Vec<String> = people
        .iter()
        .filter(|p| p.first_time)
        .map(|p| called(&p.person))
        .collect();
    if new.is_empty() {
        format!("Thanks to {} for this release!", listed(&all))
    } else if new.len() == all.len() {
        format!(
            "Welcome to {}, contributing for the first time, and thanks for this release!",
            listed(&all)
        )
    } else {
        format!(
            "Thanks to {} for this release, and welcome to {}, contributing for the first time!",
            listed(&all),
            listed(&new)
        )
    }
}

const GROUPS: [(&str, &[CommitKind]); 6] = [
    ("Features", &[CommitKind::Feature]),
    ("Fixes", &[CommitKind::Fix]),
    ("Performance", &[CommitKind::Performance]),
    ("Refactors", &[CommitKind::Refactor]),
    ("Documentation", &[CommitKind::Docs]),
    (
        "Other changes",
        &[
            CommitKind::Test,
            CommitKind::Style,
            CommitKind::Build,
            CommitKind::Chore,
            CommitKind::Revert,
            CommitKind::Other,
        ],
    ),
];

/// A commit's subject without its conventional prefix (`feat(parser)!: ` and the like), as release notes list it.
pub fn plain_subject(subject: &str) -> &str {
    let read = commitscape_core::read_subject(subject);
    if read.by == commitscape_core::KindBy::Prefix {
        read.rest
    } else {
        subject
    }
}

fn sha_of(id: Oid, link: Option<&str>) -> String {
    let hex = id.to_hex();
    let short: String = hex.chars().take(SHORT_SHA).collect();
    match link {
        Some(link) => format!("[{short}]({link}{hex})"),
        None => short,
    }
}

/// How a release's notes group its commits: by Commit Kind when at least half of them have one, else by scope when at least half have one, else by area.
pub fn notes_by(index: &commitscape_core::Index, commits: &[&CommitMeta]) -> NotesBy {
    let all = commits.len();
    let kinds = commits
        .iter()
        .filter(|c| c.kind != CommitKind::Other)
        .count();
    let scoped = commits
        .iter()
        .filter(|c| {
            commitscape_core::read_subject(index.subject_of(c))
                .scope
                .is_some()
        })
        .count();
    if all == 0 || kinds * 2 >= all {
        NotesBy::Kind
    } else if scoped * 2 >= all {
        NotesBy::Scope
    } else {
        NotesBy::Area
    }
}

fn main_area(index: &commitscape_core::Index, c: &CommitMeta) -> Option<String> {
    let mut counts: BTreeMap<String, u32> = BTreeMap::new();
    for ch in index.changes_of(c) {
        *counts
            .entry(area_of(index.paths.path(ch.file).unwrap_or_default()))
            .or_default() += 1;
    }
    let most = counts.values().copied().max()?;
    counts.into_iter().find(|(_, n)| *n == most).map(|(a, _)| a)
}

type Group<'c> = (String, Vec<(&'c CommitMeta, String)>);

fn grouped<'c>(
    index: &commitscape_core::Index,
    commits: &[&'c CommitMeta],
    by: NotesBy,
) -> Vec<Group<'c>> {
    if by == NotesBy::Kind {
        return GROUPS
            .iter()
            .map(|(title, kinds)| {
                let items = commits
                    .iter()
                    .filter(|c| kinds.contains(&c.kind))
                    .map(|c| (*c, plain_subject(index.subject_of(c)).to_string()))
                    .collect();
                ((*title).to_string(), items)
            })
            .collect();
    }
    let mut named: HashMap<String, Group<'c>> = HashMap::new();
    let mut rest: Vec<(&CommitMeta, String)> = Vec::new();
    for &c in commits {
        let subject = index.subject_of(c);
        let read = commitscape_core::read_subject(subject);
        let key = match by {
            NotesBy::Scope => read
                .scope
                .map(|s| (s.to_lowercase(), s.to_string(), read.rest.to_string())),
            _ => main_area(index, c).map(|a| {
                let title = if a.is_empty() {
                    "Top level".to_string()
                } else {
                    a.clone()
                };
                (a, title, plain_subject(subject).to_string())
            }),
        };
        match key {
            Some((key, title, line)) => named
                .entry(key)
                .or_insert_with(|| (title, Vec::new()))
                .1
                .push((c, line)),
            None => rest.push((c, plain_subject(subject).to_string())),
        }
    }
    let mut groups: Vec<Group<'c>> = named.into_values().collect();
    groups.sort_by(|x, y| y.1.len().cmp(&x.1.len()).then_with(|| x.0.cmp(&y.0)));
    groups.push(("Other changes".to_string(), rest));
    groups
}

/// A release's notes as Markdown: its commits grouped by Commit Kind (features, fixes, performance, refactors, documentation, then the rest) when at least half have a kind, else by scope, else by area (`notes_by`), each a subject without its conventional prefix and a short sha, linked when `link` is known; at most 200 lines, then how many more; the thank-you sentence last.
pub fn notes_of(
    index: &commitscape_core::Index,
    commits: &[&CommitMeta],
    link: Option<&str>,
    thanks: &str,
) -> String {
    notes_counted(index, commits, link, thanks).0
}

/// A release's notes as `notes_of` writes them, with how many commit lines they list and how many they leave out past the 200th.
pub fn notes_counted(
    index: &commitscape_core::Index,
    commits: &[&CommitMeta],
    link: Option<&str>,
    thanks: &str,
) -> (String, u32, u32) {
    let mut out = String::new();
    let mut written = 0;
    let mut left = 0;
    for (title, items) in grouped(index, commits, notes_by(index, commits)) {
        if items.is_empty() {
            continue;
        }
        if written >= NOTE_LINES {
            left += items.len();
            continue;
        }
        out.push_str(&format!("### {title}\n\n"));
        for (c, line) in items {
            if written >= NOTE_LINES {
                left += 1;
                continue;
            }
            out.push_str(&format!("- {} ({})\n", escaped(&line), sha_of(c.id, link)));
            written += 1;
        }
        out.push('\n');
    }
    if left > 0 {
        out.push_str(&format!("And {left} more.\n\n"));
    }
    if !thanks.is_empty() {
        out.push_str(thanks);
        out.push('\n');
    }
    (out, written as u32, left as u32)
}

impl Releases {
    /// Every release tag, newest first, each with whether it is on the Mainline, its default base and the commits, people and first-time contributors of the Release range from it.
    pub fn of(input: &Input<'_>) -> Releases {
        let r = Releasing::of(input);
        Releases {
            tags: r.newest().into_iter().map(|t| r.row(t)).collect(),
            lists: Lists::new(),
        }
    }
}

impl ReleaseReport {
    /// The Release range from `base` (by default the newest earlier version tag on the Mainline in the tag's family) to `tag` (`HEAD` names the head): its people, Bots, areas, Commit Kinds, Lines Changed, thank-you sentence and notes. None when either tag is unknown or not on the Mainline.
    pub fn of(input: &Input<'_>, base: Option<&str>, tag: &str) -> Option<ReleaseReport> {
        let r = Releasing::of(input);
        let tag = r.named(tag)?;
        if !tag.on_mainline() {
            return None;
        }
        let base = match base {
            Some(name) => {
                let b = r.tags.iter().find(|t| t.name == name)?;
                if !b.on_mainline() {
                    return None;
                }
                Some(b)
            }
            None => r.default_base(tag),
        };
        let index = input.index;
        let counted = input.lines_counted;
        let cx = input.context("all");
        let range = r.commits(r.range(base, tag));
        let merges = range.iter().filter(|(_, c)| c.is_merge()).count() as u32;
        let made: Vec<&CommitMeta> = range
            .iter()
            .map(|(_, c)| *c)
            .filter(|c| !c.is_merge())
            .collect();
        let mut people: HashMap<AuthorId, (u32, Lines)> = HashMap::new();
        let mut bots: HashMap<AuthorId, u32> = HashMap::new();
        let mut areas: BTreeMap<String, (u32, HashSet<FileId>, Lines)> = BTreeMap::new();
        let mut kinds: BTreeMap<CommitKind, u32> = BTreeMap::new();
        let mut files: HashSet<FileId> = HashSet::new();
        let mut total = Lines::default();
        for &c in &made {
            let lines = lines_of(index, c);
            total.add(lines);
            *kinds.entry(c.kind).or_default() += 1;
            match index.author_of(c) {
                Some(id) if index.authors.is_bot(id) => *bots.entry(id).or_default() += 1,
                Some(id) => {
                    let e = people.entry(id).or_default();
                    e.0 += 1;
                    if !c.flags.contains(CommitFlags::BLAME_IGNORED) {
                        e.1.add(lines);
                    }
                }
                None => {}
            }
            let mut touched: HashSet<String> = HashSet::new();
            for ch in index.changes_of(c) {
                files.insert(ch.file);
                let folder = area_of(index.paths.path(ch.file).unwrap_or_default());
                let e = areas.entry(folder.clone()).or_default();
                e.1.insert(ch.file);
                if let Some(d) = ch.lines() {
                    e.2.add(Lines::of(d));
                }
                if touched.insert(folder) {
                    e.0 += 1;
                }
            }
        }
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let mut people: Vec<ReleasePerson> = people
            .into_iter()
            .map(|(id, (commits, lines))| {
                let (lines_added, lines_removed) = lines.known(counted);
                ReleasePerson {
                    person: cx.person(index, id),
                    commits,
                    lines_added,
                    lines_removed,
                    first_time: r.is_first(&id, base, tag),
                    state: lasts.presence(id),
                    last_commit: lasts.last(id),
                }
            })
            .collect();
        people.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
                .then(x.person.id.cmp(&y.person.id))
        });
        let mut bots: Vec<PersonCommits> = bots
            .into_iter()
            .map(|(id, commits)| PersonCommits {
                person: cx.person(index, id),
                commits,
            })
            .collect();
        bots.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
        });
        let mut areas: Vec<ReleaseArea> = areas
            .into_iter()
            .map(|(folder, (commits, files, lines))| {
                let (lines_added, lines_removed) = lines.known(counted);
                ReleaseArea {
                    folder,
                    commits,
                    files: files.len() as u32,
                    lines_added,
                    lines_removed,
                }
            })
            .collect();
        areas.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.folder.cmp(&y.folder))
        });
        let thanks = thanks_of(&people);
        let (notes, notes_lines, notes_left) =
            notes_counted(index, &made, input.commit_link, &thanks);
        let read = kinds_read(index, made.iter().copied());
        let (lines_added, lines_removed) = total.known(counted);
        Some(ReleaseReport {
            tag: tag.name.to_string(),
            base: base.map(|b| b.name.to_string()),
            tag_time: tag.time,
            base_time: base.map(|b| b.time),
            commits: made.len() as u32,
            merges,
            people,
            bots,
            areas,
            kinds: CommitKind::EVERY
                .iter()
                .filter_map(|k| {
                    kinds.get(k).map(|&commits| KindCount {
                        kind: k.label().to_string(),
                        commits,
                    })
                })
                .collect(),
            classified: read.classified,
            scopes: read.scopes,
            scopes_total: read.scopes_total,
            scoped_commits: read.scoped_commits,
            files: files.len() as u32,
            lines_added,
            lines_removed,
            thanks,
            notes_by: notes_by(index, &made),
            why_empty: why_empty(tag, base, made.len() as u32),
            notes,
            notes_lines,
            notes_left,
            lists: Lists::new(),
        })
    }
}

/// Whether `name` is a release tag of the history (or `HEAD`) and, if so, whether it is on the Mainline; None for a name it does not know.
pub fn on_mainline(input: &Input<'_>, name: &str) -> Option<bool> {
    Releasing::of(input).named(name).map(Tag::on_mainline)
}

/// The Release Section a Report is asked for: None when no tag is asked or there is no such Release range.
pub fn answer(input: &Input<'_>, asked: &Asked) -> Option<ReleaseReport> {
    let tag = asked.get("tag")?;
    ReleaseReport::of(input, asked.get("base").map(String::as_str), tag)
}

/// The Release params a Shared Report holds: each of the newest 20 tags that has a default base, with that base.
pub fn written(input: &Input<'_>) -> Vec<Asked> {
    let r = Releasing::of(input);
    r.newest()
        .into_iter()
        .filter_map(|t| {
            let base = r.default_base(t)?;
            Some(Asked::from([
                ("base".to_string(), base.name.to_string()),
                ("tag".to_string(), t.name.to_string()),
            ]))
        })
        .take(WRITTEN)
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::borrow::Cow;
    use std::collections::HashMap;

    use commitscape_core::{Index, LineDelta};
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, mainline, Mainline, ScriptedRepo};
    use commitscape_metrics::Options;

    use super::*;

    const DAY0: i64 = 1_704_067_200;
    const DAY: i64 = 86_400;
    const ANN: (&str, &str) = ("Ann", "ann@example.com");
    const BOB: (&str, &str) = ("Bob", "bob@example.com");
    const CAT: (&str, &str) = ("Cat", "cat@example.com");
    const DAN: (&str, &str) = ("Dan", "dan@example.com");
    const BOT: (&str, &str) = ("dependabot[bot]", "bot@example.com");

    fn blob(n: u8) -> Oid {
        Oid([n; 20])
    }

    struct Repo {
        index: Index,
        line: Mainline,
        tags: Vec<(String, String)>,
        logins: HashMap<AuthorId, String>,
    }

    fn repo() -> Repo {
        let scripted = ScriptedRepo::new()
            .commit(DAY0 + DAY, ANN, &[(b"src/core/a.rs", Added, blob(1))])
            .said("feat: start")
            .commit(
                DAY0 + 2 * DAY,
                ANN,
                &[(b"src/core/a.rs", Modified, blob(2))],
            )
            .said("fix(core): a bug")
            .commit(
                DAY0 + 3 * DAY,
                BOB,
                &[(b"src/parser/deep/p.rs", Added, blob(3))],
            )
            .said("feat(parser)!: a parser")
            .commit(DAY0 + 4 * DAY, CAT, &[(b"README.md", Added, blob(4))])
            .said("docs: a readme")
            .at(3)
            .commit(
                DAY0 + 5 * DAY,
                ANN,
                &[(b"src/core/a.rs", Modified, blob(5))],
            )
            .said("perf: faster")
            .merge(DAY0 + 6 * DAY, ANN, 4, &[])
            .said("Merge branch 'side'")
            .commit(DAY0 + 7 * DAY, BOT, &[(b"Cargo.lock", Added, blob(7))])
            .said("chore(deps): bump things")
            .at(2)
            .commit(
                DAY0 + 8 * DAY,
                DAN,
                &[(b"src/core/a.rs", Modified, blob(8))],
            )
            .said("fix: on a branch")
            .at(7)
            .head_file(b"src/core/a.rs", "a\n");
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let line = match mainline(&scripted, &index) {
            Ok(m) => m,
            Err(never) => match never {},
        };
        let hex_of = |subject: &str| {
            index
                .commits
                .iter()
                .find(|c| index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default()
        };
        let tags = vec![
            ("v1.0.0".to_string(), hex_of("fix(core): a bug")),
            ("tools-0.1.0".to_string(), hex_of("feat(parser)!: a parser")),
            ("v1.1.0".to_string(), hex_of("chore(deps): bump things")),
            ("v1.0.1".to_string(), hex_of("fix: on a branch")),
        ];
        let logins = index
            .authors
            .iter()
            .filter(|(_, a)| a.name == "Bob")
            .map(|(id, _)| (id, "bob".to_string()))
            .collect();
        Repo {
            index,
            line,
            tags,
            logins,
        }
    }

    fn input<'a>(r: &'a Repo, lines: bool, link: Option<&'a str>) -> Input<'a> {
        Input {
            index: &r.index,
            anchor: DAY0 + 10 * DAY,
            options: Options::default(),
            releases: &[],
            release_commits: &r.tags,
            mainline: &r.line.bits,
            arrival: &r.line.arrival,
            lines_counted: lines,
            commit_link: link,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(r.logins.clone()),
        }
    }

    fn names(people: &[ReleasePerson]) -> Vec<(&str, u32, bool)> {
        people
            .iter()
            .map(|p| (p.person.name.as_str(), p.commits, p.first_time))
            .collect()
    }

    #[test]
    fn a_tags_family_is_the_name_before_its_version() {
        let family = |name: &str| tag_family_of(name);
        let named = |key: &str, sep: &str| TagFamily {
            key: key.to_string(),
            sep: sep.to_string(),
        };
        assert_eq!(family("ignore-0.4.3"), named("ignore", "-"));
        assert_eq!(family("ignore-0.4.33"), named("ignore", "-"));
        assert_eq!(family("15.2.0"), named("", ""));
        assert_eq!(family("14.1.1"), named("", ""));
        assert_eq!(family("grep-0.3"), named("grep", "-"));
        assert_eq!(family("nightly"), named(OTHER_TAGS, ""));
        assert_eq!(family("status"), named(OTHER_TAGS, ""));
        assert_eq!(family("v19.1.10"), named("", ""));
        assert_eq!(family("v0.3-rc1"), named("", ""));
        assert_eq!(family("v2.0-rc.1"), named("", ""));
        assert_eq!(family("a-1.0"), named("a", "-"));
        assert_eq!(family("b-1.0"), named("b", "-"));
        assert_eq!(family("@scope/pkg@1.2.3"), named("@scope/pkg", "@"));
        assert_eq!(family("release/v2.1.0"), named("release", "/"));
        assert_eq!(family("v1"), named(OTHER_TAGS, ""));
        assert_eq!(family(""), named(OTHER_TAGS, ""));
    }

    #[test]
    fn a_release_range_is_what_arrived_on_the_mainline_after_its_base() {
        let r = repo();
        let report = ReleaseReport::of(&input(&r, false, None), None, "v1.1.0");
        let Some(report) = report else {
            panic!("v1.1.0 is on the Mainline");
        };
        assert_eq!(report.base.as_deref(), Some("v1.0.0"));
        assert_eq!(report.base_time, Some(DAY0 + 2 * DAY));
        assert_eq!(report.tag_time, DAY0 + 7 * DAY);
        assert_eq!((report.commits, report.merges), (4, 1));
        assert_eq!(
            names(&report.people),
            vec![("Ann", 1, false), ("Bob", 1, true), ("Cat", 1, true)]
        );
        assert_eq!(report.bots.len(), 1);
        assert_eq!(report.bots[0].person.name, "dependabot[bot]");
        assert_eq!(
            report
                .kinds
                .iter()
                .map(|k| (k.kind.as_str(), k.commits))
                .collect::<Vec<_>>(),
            vec![
                ("features", 1),
                ("docs", 1),
                ("performance", 1),
                ("chores", 1)
            ]
        );
        assert_eq!(
            report
                .areas
                .iter()
                .map(|a| (a.folder.as_str(), a.commits, a.files))
                .collect::<Vec<_>>(),
            vec![("", 2, 2), ("src/core/", 1, 1), ("src/parser/", 1, 1)]
        );
        assert_eq!(report.files, 4);
        assert_eq!(report.why_empty, None);
        assert!(report.people.iter().all(|p| p.last_commit.is_some()));
        assert_eq!((report.lines_added, report.lines_removed), (None, None));
        assert!(report.areas.iter().all(|a| a.lines_added.is_none()));
        assert_eq!(
            report.thanks,
            "Thanks to Ann, @bob and Cat for this release, and welcome to @bob and Cat, contributing for the first time!"
        );
    }

    #[test]
    fn any_base_on_the_mainline_can_be_asked_for() {
        let r = repo();
        let i = input(&r, false, None);
        let Some(from_tools) = ReleaseReport::of(&i, Some("tools-0.1.0"), "v1.1.0") else {
            panic!("both are on the Mainline");
        };
        assert_eq!(from_tools.base.as_deref(), Some("tools-0.1.0"));
        assert_eq!(from_tools.commits, 3);
        assert_eq!(
            names(&from_tools.people),
            vec![("Ann", 1, false), ("Cat", 1, true)]
        );
        let Some(first) = ReleaseReport::of(&i, None, "v1.0.0") else {
            panic!("v1.0.0 is on the Mainline");
        };
        assert_eq!((first.base, first.commits), (None, 2));
        assert_eq!(names(&first.people), vec![("Ann", 2, true)]);
        assert_eq!(
            first.thanks,
            "Welcome to Ann, contributing for the first time, and thanks for this release!"
        );
    }

    #[test]
    fn a_tag_off_the_mainline_or_unknown_has_no_release_range() {
        let r = repo();
        let i = input(&r, false, None);
        assert_eq!(ReleaseReport::of(&i, None, "v1.0.1"), None);
        assert_eq!(ReleaseReport::of(&i, Some("v1.0.1"), "v1.1.0"), None);
        assert_eq!(ReleaseReport::of(&i, None, "v9.9.9"), None);
        assert_eq!(ReleaseReport::of(&i, Some("v9.9.9"), "v1.1.0"), None);
        assert_eq!(answer(&i, &Asked::new()), None);
        let rows = Releases::of(&i).tags;
        let off = rows.iter().find(|t| t.name == "v1.0.1");
        assert_eq!(
            off.and_then(|t| t.why_empty.clone()).as_deref(),
            Some("v1.0.1 is not on the default branch, so it has no Release range")
        );
        let on = rows.iter().find(|t| t.name == "v1.1.0");
        assert_eq!(on.map(|t| t.why_empty.clone()), Some(None));
    }

    #[test]
    fn the_default_base_is_the_newest_earlier_tag_of_the_family_and_head_names_the_head() {
        let r = repo();
        let i = input(&r, false, None);
        let rows = Releases::of(&i).tags;
        let row = |name: &str| rows.iter().find(|t| t.name == name).cloned();
        assert_eq!(
            rows.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
            vec!["v1.0.1", "v1.1.0", "tools-0.1.0", "v1.0.0"]
        );
        let Some(v110) = row("v1.1.0") else {
            panic!("listed");
        };
        assert_eq!(v110.base.as_deref(), Some("v1.0.0"));
        assert_eq!((v110.commits, v110.people, v110.first_time), (4, 3, 2));
        assert!(v110.mainline);
        assert_eq!(row("tools-0.1.0").and_then(|t| t.base), None);
        assert_eq!(row("v1.0.0").map(|t| (t.base, t.commits)), Some((None, 2)));
        let Some(off) = row("v1.0.1") else {
            panic!("listed");
        };
        assert!(!off.mainline);
        assert_eq!((off.base, off.commits), (None, 0));
        assert_eq!(
            written(&i),
            vec![Asked::from([
                ("base".to_string(), "v1.0.0".to_string()),
                ("tag".to_string(), "v1.1.0".to_string()),
            ])]
        );
        let head = ReleaseReport::of(&i, None, HEAD);
        let tagged = ReleaseReport::of(&i, None, "v1.1.0");
        assert_eq!(head.as_ref().map(|h| h.tag.as_str()), Some(HEAD));
        assert_eq!(
            head.map(|h| (h.base, h.commits, h.notes)),
            tagged.map(|t| (t.base, t.commits, t.notes))
        );
    }

    #[test]
    fn lines_changed_are_summed_only_when_counted() {
        let mut r = repo();
        for (n, ch) in r.index.changes.vec_mut().iter_mut().enumerate() {
            ch.set_lines(Some(LineDelta {
                added: 10 + n as u32,
                removed: 1,
            }));
        }
        let Some(report) = ReleaseReport::of(&input(&r, true, None), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let added: u64 = report.areas.iter().filter_map(|a| a.lines_added).sum();
        assert_eq!(report.lines_added, Some(added));
        assert_eq!(report.lines_removed, Some(4));
        assert!(report.people.iter().all(|p| p.lines_added.is_some()));
    }

    #[test]
    fn an_area_or_person_with_no_counted_change_has_no_lines_changed() {
        let mut r = repo();
        let at_root: Vec<bool> = (0..r.index.paths.len())
            .map(|i| {
                r.index
                    .paths
                    .path(commitscape_core::FileId(i as u32))
                    .is_some_and(|p| !p.contains(&b'/'))
            })
            .collect();
        for ch in r.index.changes.vec_mut().iter_mut() {
            let counted = !at_root.get(ch.file.idx()).copied().unwrap_or(false);
            ch.set_lines(counted.then_some(LineDelta {
                added: 3,
                removed: 1,
            }));
        }
        let Some(report) = ReleaseReport::of(&input(&r, true, None), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let root = report.areas.iter().find(|a| a.folder.is_empty());
        assert_eq!(root.map(|a| (a.files, a.lines_added)), Some((2, None)));
        assert_eq!(
            (report.lines_added, report.lines_removed),
            (Some(6), Some(2))
        );
        let cat = report.people.iter().find(|p| p.person.name == "Cat");
        assert_eq!(cat.map(|p| p.lines_added), Some(None));
    }

    #[test]
    fn the_notes_group_commits_by_kind_and_thank_people_last() {
        let r = repo();
        let link = "https://github.com/acme/rocket/commit/";
        let Some(report) = ReleaseReport::of(&input(&r, false, Some(link)), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let sha = |subject: &str| {
            let id = r
                .index
                .commits
                .iter()
                .find(|c| r.index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default();
            format!("[{}]({link}{id})", &id[..7])
        };
        let want = format!(
            "### Features\n\n- a parser ({})\n\n### Performance\n\n- faster ({})\n\n### Documentation\n\n- a readme ({})\n\n### Other changes\n\n- bump things ({})\n\n{}\n",
            sha("feat(parser)!: a parser"),
            sha("perf: faster"),
            sha("docs: a readme"),
            sha("chore(deps): bump things"),
            report.thanks
        );
        assert_eq!(report.notes, want);
    }

    #[test]
    fn the_notes_stop_at_two_hundred_lines() {
        let mut scripted = ScriptedRepo::new();
        for n in 0..205u32 {
            scripted = scripted
                .commit(
                    DAY0 + i64::from(n) * 60,
                    ANN,
                    &[(
                        b"a.txt",
                        if n == 0 { Added } else { Modified },
                        blob(n as u8),
                    )],
                )
                .said(&format!("fix: number {n}"));
        }
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let made: Vec<&CommitMeta> = index.commits.iter().collect();
        let notes = notes_of(&index, &made, None, "Thanks!");
        assert_eq!(notes.lines().filter(|l| l.starts_with("- ")).count(), 200);
        assert!(notes.ends_with("And 5 more.\n\nThanks!\n"), "{notes}");
        assert!(notes.starts_with("### Fixes\n\n- number 0 ("));
    }

    fn notes_for(said: &[(&str, &[u8])]) -> (NotesBy, String) {
        let mut scripted = ScriptedRepo::new();
        for (n, (subject, path)) in said.iter().enumerate() {
            scripted = scripted
                .commit(DAY0 + n as i64 * 60, ANN, &[(path, Added, blob(n as u8))])
                .said(subject);
        }
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let made: Vec<&CommitMeta> = index.commits.iter().collect();
        (notes_by(&index, &made), notes_of(&index, &made, None, ""))
    }

    #[test]
    fn notes_group_by_scope_when_few_commits_have_a_kind_and_else_by_area() {
        let (by, notes) = notes_for(&[
            ("[DevTools] Tweak the tree", b"src/a.rs"),
            ("[DevTools] Polish the panel", b"src/b.rs"),
            ("[Fizz] Outline a boundary", b"src/c.rs"),
            ("Tweak the build", b"src/d.rs"),
            ("Fix the walk", b"src/e.rs"),
        ]);
        assert_eq!(by, NotesBy::Scope);
        let titles: Vec<&str> = notes.lines().filter(|l| l.starts_with("### ")).collect();
        assert_eq!(titles, ["### DevTools", "### Fizz", "### Other changes"]);
        assert!(notes.contains("- Tweak the tree ("), "{notes}");
        let (by, notes) = notes_for(&[
            ("Tweak one", b"lib/x/a.rs"),
            ("Tweak two", b"lib/x/b.rs"),
            ("Tweak three", b"top.rs"),
        ]);
        assert_eq!(by, NotesBy::Area);
        let titles: Vec<&str> = notes.lines().filter(|l| l.starts_with("### ")).collect();
        assert_eq!(titles, ["### lib/x/", "### Top level"]);
        let (by, _) = notes_for(&[("Fix one", b"a.rs"), ("Tweak two", b"b.rs")]);
        assert_eq!(by, NotesBy::Kind);
    }

    #[test]
    fn subjects_lose_only_a_conventional_prefix() {
        assert_eq!(plain_subject("feat(ui)!: dark mode"), "dark mode");
        assert_eq!(plain_subject("fix: x: y"), "x: y");
        assert_eq!(plain_subject("note: kept"), "note: kept");
        assert_eq!(plain_subject("[DevTools] Fix x"), "[DevTools] Fix x");
        assert_eq!(plain_subject("Revert \"feat: x\""), "Revert \"feat: x\"");
        assert_eq!(
            escaped("<!-- hide --> *all* of [this](x) ~~now~~ a\\b"),
            "\\<!-- hide --> \\*all\\* of \\[this\\](x) \\~\\~now\\~\\~ a\\\\b"
        );
        assert_eq!(
            escaped("keep `a_b*<c>` and ``x ` y`` but not_this"),
            "keep `a_b*<c>` and ``x ` y`` but not\\_this"
        );
        assert_eq!(escaped("a lone ` tick_"), "a lone ` tick\\_");
        assert_eq!(area_of(b"README.md"), "");
        assert_eq!(area_of(b"src/a.rs"), "src/");
        assert_eq!(area_of(b"src/parser/deep/p.rs"), "src/parser/");
    }
}
