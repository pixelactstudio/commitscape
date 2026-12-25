use std::collections::HashSet;
use std::sync::Arc;

use commitscape_core::{civil_from_unix, CommitMeta, FileClass, FileId};
use commitscape_metrics::facts::Tally;
use commitscape_report::api::PersonRef;
use serde::Serialize;

use crate::git::{FILE_BIG, FILE_BINARY, FILE_BYTES_MAX, FILE_LINK, FILE_STORED};
use crate::languages::{is_binary_path, language_of};
use crate::loaded::LoadedPack;
use crate::pulls::pull_of;
use crate::view::{
    compare_text, counts, joined, kind_code, lines_of, person_of, Among, Lines, Under, OTHER,
};

pub const CODE_LOG_PAGE: usize = 50;

const FIXES: u8 = 1;
const HOLDERS: usize = 5;
const YEAR_OWNERS: usize = 3;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeFile {
    pub sha: String,
    pub bytes: u64,
    pub lines: u32,
    pub class: &'static str,
    pub lang: &'static str,
    pub flags: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeMoment {
    pub at: i64,
    pub sha: String,
    pub subject: String,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeHolder {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
    pub maintainer: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct YearOwner {
    pub person: PersonRef,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeYear {
    pub year: i64,
    pub commits: u32,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub owners: Vec<YearOwner>,
    pub others: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeStory {
    pub path: String,
    pub kind: &'static str,
    pub anchor: i64,
    pub file: Option<CodeFile>,
    pub files: usize,
    pub bytes: u64,
    pub lines: u64,
    pub commits: usize,
    pub counted: u32,
    pub people: usize,
    pub born: Option<CodeMoment>,
    pub last: Option<CodeMoment>,
    pub holders: Vec<CodeHolder>,
    pub bus_factor: Option<usize>,
    pub fixes: u32,
    pub classified: u32,
    pub years: Vec<CodeYear>,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodePull {
    pub number: u32,
    pub title: Option<String>,
    pub state: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeCommit {
    pub sha: String,
    pub at: i64,
    pub offset: i16,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub kind: u8,
    pub bulk: bool,
    pub pull: Option<CodePull>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeLog {
    pub path: String,
    pub total: usize,
    pub page: u32,
    pub pages: usize,
    pub commits: Vec<CodeCommit>,
}

struct Wanted {
    kind: &'static str,
    under: Option<Arc<Under>>,
    among: Among,
}

impl Wanted {
    fn files(&self) -> &[FileId] {
        self.under.as_ref().map_or(&[], |u| u.files.as_slice())
    }

    fn commits(&self) -> usize {
        self.under.as_ref().map_or(0, |u| u.on_mainline.len())
    }

    fn newest(&self, skipped: usize) -> impl Iterator<Item = u32> + '_ {
        let under = self.under.iter();
        under.flat_map(move |u| u.on_mainline.newest(skipped))
    }
}

fn wanted(held: &LoadedPack, path: &str) -> Wanted {
    let index = &held.pack.index;
    let folder = path.is_empty() || path.ends_with('/');
    let there = folder || held.view().live_file(index, path).is_some();
    let under = there.then(|| held.under(path));
    let under = under.filter(|u| !u.files.is_empty());
    let files = under.as_ref().map(|u| u.files.as_slice());
    Wanted {
        among: Among::of(index, files.unwrap_or_default()),
        kind: match (&under, folder) {
            (None, _) => "missing",
            (Some(_), true) => "folder",
            (Some(_), false) => "file",
        },
        under,
    }
}

fn class_label(class: FileClass) -> &'static str {
    match class {
        FileClass::Source => "source",
        FileClass::Prose => "prose",
        FileClass::Generated => "generated",
        FileClass::Vendored => "vendored",
        FileClass::Binary => "binary",
        FileClass::Symlink => "symlink",
    }
}

fn moment(held: &LoadedPack, c: &CommitMeta) -> CodeMoment {
    CodeMoment {
        at: c.time,
        sha: c.id.to_hex(),
        subject: String::new(),
        person: held.pack.index.author_of(c).map(|p| held.person(p)),
    }
}

fn bus_factor(owners: &[u32], total: u32) -> Option<usize> {
    if total == 0 {
        return None;
    }
    let mut held = 0u64;
    let mut n = 0;
    for &commits in owners {
        held += u64::from(commits);
        n += 1;
        if held as f64 > 0.8 * f64::from(total) {
            break;
        }
    }
    Some(n)
}

struct Year {
    year: i64,
    commits: u32,
    counted: u32,
    lines: Lines,
}

impl Year {
    fn told(self, held: &LoadedPack, makers: &mut Tally) -> CodeYear {
        let mut top = makers.owners();
        makers.clear();
        top.truncate(YEAR_OWNERS);
        let shown: u32 = top.iter().map(|o| o.commits).sum();
        let lines = self.lines.filter(|_| held.pack.lines_mainline);
        CodeYear {
            year: self.year,
            commits: self.commits,
            added: lines.map(|l| l.0),
            removed: lines.map(|l| l.1),
            owners: top
                .into_iter()
                .map(|o| YearOwner {
                    person: held.person(o.author),
                    commits: o.commits,
                })
                .collect(),
            others: self.counted.saturating_sub(shown),
        }
    }
}

/// A file's or folder's story, as `storyOf` told it and `codeStory` read the other paths a file had: what it is at HEAD, its commits and people, when it was born and last changed, who holds it and whether they are still a Maintainer, its share of fixes and its years.
pub fn story(held: &LoadedPack, path: &str) -> CodeStory {
    let pack = &held.pack;
    let index = &pack.index;
    let view = held.view();
    let want = wanted(held, path);
    let mut bytes = 0u64;
    let mut lines = 0u64;
    for &f in want.files() {
        let h = view.head(index, f);
        bytes += h.map_or(0, |h| h.bytes);
        lines += h
            .filter(|h| h.class != FileClass::Binary)
            .map_or(0, |h| u64::from(h.loc));
    }
    let head = if want.kind == "file" {
        want.files().first().and_then(|&f| view.head(index, f))
    } else {
        None
    };
    let file = head.map(|h| {
        let binary = h.class == FileClass::Binary || is_binary_path(path);
        let link = if h.class == FileClass::Symlink {
            FILE_LINK
        } else {
            0
        };
        let kind = if binary {
            FILE_BINARY
        } else if h.bytes > FILE_BYTES_MAX {
            FILE_BIG
        } else {
            FILE_STORED
        };
        CodeFile {
            sha: h.blob.to_hex(),
            bytes: h.bytes,
            lines: if binary { 0 } else { h.loc },
            class: class_label(h.class),
            lang: language_of(path),
            flags: link | kind,
        }
    });
    let mut people = Tally::new(index.authors.len());
    let mut owners = Tally::new(index.authors.len());
    let mut makers = Tally::new(index.authors.len());
    let mut years: Vec<CodeYear> = Vec::new();
    let mut now: Option<Year> = None;
    let (mut counted, mut fixes, mut classified) = (0u32, 0u32, 0u32);
    let (mut born, mut last) = (None, None);
    for c in want.newest(0).filter_map(|c| index.commits.get(c as usize)) {
        last = last.or(Some(c));
        born = Some(c);
        let p = person_of(index, c);
        if let Some(p) = p {
            people.add(p);
        }
        let year = civil_from_unix(c.time).0;
        if now.as_ref().is_some_and(|y| y.year != year) {
            years.extend(now.take().map(|y| y.told(held, &mut makers)));
        }
        let y = now.get_or_insert(Year {
            year,
            commits: 0,
            counted: 0,
            lines: None,
        });
        y.commits += 1;
        y.lines = joined(y.lines, lines_of(index, c, |f| want.among.has(f)));
        if !counts(&pack.options, c) {
            continue;
        }
        counted += 1;
        y.counted += 1;
        let kind = kind_code(c);
        if kind != OTHER {
            classified += 1;
        }
        if kind == FIXES {
            fixes += 1;
        }
        if let Some(who) = p {
            owners.add(who);
            makers.add(who);
        }
    }
    years.extend(now.map(|y| y.told(held, &mut makers)));
    years.reverse();
    let owners = owners.owners();
    let holders = owners
        .iter()
        .take(HOLDERS)
        .map(|o| CodeHolder {
            person: held.person(o.author),
            commits: o.commits,
            share: if counted > 0 {
                f64::from(o.commits) / f64::from(counted)
            } else {
                0.0
            },
            maintainer: view.maintainers(index).contains(&o.author),
        })
        .collect();
    let paths = if want.kind == "file" {
        other_paths(held, want.files().first().copied(), path)
    } else {
        Vec::new()
    };
    CodeStory {
        path: path.to_string(),
        kind: want.kind,
        anchor: pack.anchor,
        file,
        files: want.files().len(),
        bytes,
        lines,
        commits: want.commits(),
        counted,
        people: people.people(),
        born: born.map(|c| moment(held, c)),
        last: last.map(|c| moment(held, c)),
        holders,
        bus_factor: if want.kind == "folder" {
            let commits: Vec<u32> = owners.iter().map(|o| o.commits).collect();
            bus_factor(&commits, counted)
        } else {
            None
        },
        fixes,
        classified,
        years,
        paths,
    }
}

fn other_paths(held: &LoadedPack, file: Option<FileId>, path: &str) -> Vec<String> {
    let Some(file) = file else {
        return Vec::new();
    };
    let mut paths: Vec<String> = held
        .pack
        .index
        .paths
        .earlier(file)
        .map(|p| String::from_utf8_lossy(p).into_owned())
        .filter(|p| p != path)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    paths.sort_by(|a, b| compare_text(a, b));
    paths
}

/// One page of every commit that touched a file or folder at HEAD, newest first, merges left out, as `codeLog` answered before it looked up pull requests: each commit's lines there, its kind, and the pull request its subject names, with no title or state.
pub fn code_log(held: &LoadedPack, path: &str, page: u32) -> CodeLog {
    let pack = &held.pack;
    let index = &pack.index;
    let want = wanted(held, path);
    let total = want.commits();
    let pages = total.div_ceil(CODE_LOG_PAGE).max(1);
    let from = (page as usize).saturating_sub(1) * CODE_LOG_PAGE;
    let commits = want
        .newest(from)
        .take(CODE_LOG_PAGE)
        .filter_map(|c| index.commits.get(c as usize))
        .map(|c| {
            let lines = lines_of(index, c, |f| want.among.has(f)).filter(|_| pack.lines_mainline);
            let subject = index.subject_of(c);
            CodeCommit {
                sha: c.id.to_hex(),
                at: c.time,
                offset: c.offset_minutes,
                subject: subject.to_string(),
                person: index.author_of(c).map(|p| held.person(p)),
                added: lines.map(|l| l.0),
                removed: lines.map(|l| l.1),
                kind: kind_code(c),
                bulk: !counts(&pack.options, c),
                pull: pull_of(subject).map(|number| CodePull {
                    number,
                    title: None,
                    state: None,
                }),
            }
        })
        .collect();
    CodeLog {
        path: path.to_string(),
        total,
        page,
        pages,
        commits,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bus_factor_is_the_fewest_who_hold_more_than_four_fifths() {
        assert_eq!(bus_factor(&[8, 2], 10), Some(2));
        assert_eq!(bus_factor(&[9, 1], 10), Some(1));
        assert_eq!(bus_factor(&[81, 19], 100), Some(1));
        assert_eq!(bus_factor(&[6, 3, 1], 10), Some(2));
        assert_eq!(bus_factor(&[], 0), None);
    }
}
