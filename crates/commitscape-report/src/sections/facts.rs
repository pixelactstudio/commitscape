use std::cmp::Reverse;
use std::collections::HashSet;

use commitscape_core::{AuthorId, CommitMeta, FileId, Index};
use commitscape_metrics::{Analysis, Role, Window};
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::{all_fixes, first_few, Axis, Counted, Group, Groups, Tally};
use super::releases::SHORT_SHA;
use super::risk::{hot, Periods};
use super::waiting::Shipping;
use super::{Held, Input};
use crate::api::{file_named, Context, PersonRef};

pub const PATH: &str = "/api/file/facts";

pub const COMMIT_PATH: &str = "/api/commit/facts";

pub const COMMIT_FILES: usize = 50;

pub const AFTER: usize = 10;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileFacts {
    pub window: String,
    pub path: String,
    pub periods: Periods,
    pub lines: u32,
    pub longer: u32,
    pub files: u32,
    pub hotspot: bool,
    pub churn_rank: Option<u32>,
    pub changed: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub fixes: u32,
    pub repo_commits: u32,
    pub repo_fixes: u32,
    pub first: Option<FileMoment>,
    pub last: Option<FileMoment>,
    pub released: Option<FileReleased>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileMoment {
    pub sha: String,
    pub time: i64,
    pub subject: String,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileReleased {
    pub since: String,
    pub held: u32,
    pub of: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitFacts {
    pub sha: String,
    pub files: Vec<CommitFileFact>,
    pub files_total: u32,
    pub hotspots: u32,
    pub test: CommitTest,
    pub after: Vec<LaterCommit>,
    pub after_total: u32,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum CommitTest {
    With,
    Without,
    None,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitFileFact {
    pub path: String,
    pub role: String,
    pub lines: Option<u32>,
    pub churn: u32,
    pub hotspot: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LaterCommit {
    pub sha: String,
    pub time: i64,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub files: u32,
}

fn moment(index: &Index, cx: &Context<'_>, c: &CommitMeta) -> FileMoment {
    FileMoment {
        sha: c.id.to_hex(),
        time: c.time,
        subject: index.subject_of(c).to_string(),
        person: index
            .author_of(c)
            .filter(|&p| !index.authors.is_bot(p))
            .map(|p| cx.person(index, p)),
    }
}

impl FileFacts {
    /// What stands beside one file at HEAD: how many files are longer, its rank by Churn, its counted commits and fixes over the Window beside the repository's, its first and last commit, and in how many stable releases it has been since the first that held it. `reader` adds one person's commits. None for a path that is no file people wrote at HEAD.
    pub fn of(
        input: &Input<'_>,
        held: &impl Held,
        a: &Analysis<'_>,
        label: &str,
        path: &str,
        reader: Option<AuthorId>,
    ) -> Option<FileFacts> {
        let index = input.index;
        let file = file_named(index, path)?;
        let row = a.files().head.get(file.idx()).copied()?;
        let head = index
            .head
            .get(row as usize)
            .filter(|h| h.class.is_rankable() && !a.files().is_skipped(file))?;
        let cx = input.context(label);
        let axis = Axis::of(a);
        let dirs = Dirs::of(a);
        let mut groups = Groups::new(dirs.clone());
        groups.push_file(Group::default(), file);
        let found = groups.tallies(a, &axis, &[0]);
        let tally = found.first()?;
        let theirs = reader.map(|id| groups.tallies_of(a, &axis, id));
        let churns = a.churned();
        let churn_of = |f: FileId| churns.get(f.idx()).copied().unwrap_or(0);
        let churn = churn_of(file);
        let (mut longer, mut changed, mut busier) = (0u32, 0u32, 0u32);
        for h in dirs.written(index) {
            longer += u32::from(h.loc > head.loc);
            let n = churn_of(h.file);
            changed += u32::from(n > 0);
            busier += u32::from(n > churn);
        }
        let ever = a.by_file().within(file.idx(), &a.until());
        let commit = |p: Option<&u32>| a.track().commit(index, *p? as usize);
        let first = commit(ever.first());
        Some(FileFacts {
            window: label.to_string(),
            path: path.to_string(),
            periods: axis.told(),
            lines: head.loc,
            longer,
            files: dirs.held(0).files,
            hotspot: hot(a).found.iter().any(|h| h.file == file),
            churn_rank: (churn > 0).then_some(busier + 1),
            changed,
            commits: tally.commits,
            counts: tally.counts.clone(),
            fixes: tally.fixes,
            repo_commits: a.commits().counted as u32,
            repo_fixes: all_fixes(a),
            first: first.map(|c| moment(index, &cx, c)),
            last: commit(ever.last()).map(|c| moment(index, &cx, c)),
            released: first.and_then(|c| {
                let shipping = Shipping::held(input, held);
                let (since, held, of) = shipping.iter().find_map(|s| s.holding(input, c))?;
                Some(FileReleased { since, held, of })
            }),
            yours: theirs
                .as_ref()
                .and_then(|t| t.first())
                .map(Tally::counted),
        })
    }
}

/// The commit a sha names, as `releases::commit_named` finds it.
fn commit_named<'i>(a: &Analysis<'i>, sha: &str) -> Option<&'i CommitMeta> {
    let index = a.index();
    let sha = sha.trim().to_ascii_lowercase();
    if sha.len() < SHORT_SHA || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let starts = a.facts().starts(index);
    let mut named = starts.named(index, &sha);
    let at = named.next()?;
    match named.next() {
        Some(_) => None,
        None => index.commits.get(at),
    }
}

/// The counted commits after a moment that changed some files, newest first: the first few with how many of them each changed, and how many there are.
fn changing_after(a: &Analysis<'_>, files: &HashSet<FileId>, time: i64) -> (Vec<(usize, u32)>, u32) {
    let track = a.track();
    let from = track.time.partition_point(|&t| t <= time);
    let after = from.min(a.span().end)..a.span().end;
    let mut changed = vec![0u32; after.len()];
    for f in files {
        for &p in a.by_file().within(f.idx(), &after) {
            if let Some(n) = changed.get_mut(p as usize - after.start) {
                *n += u32::from(track.is_counted(p as usize));
            }
        }
    }
    let found = || after.clone().zip(&changed).rev().filter(|(_, &n)| n > 0);
    let newest = found().take(AFTER).map(|(p, &n)| (p, n)).collect();
    (newest, found().count() as u32)
}

impl CommitFacts {
    /// What stands around one commit: the files it changed with their Churn over the last 365 days and whether each is a Hotspot of them, those first, whether a test changed with its code, and the commits on the Mainline that changed the same files after it, newest first. None for a sha the history does not hold.
    pub fn of(input: &Input<'_>, sha: &str) -> Option<CommitFacts> {
        let index = input.index;
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let c = commit_named(&whole, sha)?;
        let cx = input.context("1y");
        let year = whole.over(Window::last(365, input.anchor));
        let (roles, heads) = (whole.files(), &whole.files().head);
        let hot = hot(&year);
        let changed: HashSet<FileId> = index.changes_of(c).iter().map(|ch| ch.file).collect();
        let mut files: Vec<(bool, u32, FileId)> = changed
            .iter()
            .map(|&f| (false, year.churn_of(f), f))
            .collect();
        let mut hotspots = 0;
        for h in hot.found.iter().filter(|h| changed.contains(&h.file)) {
            hotspots += 1;
            for file in files.iter_mut().filter(|(_, _, f)| *f == h.file) {
                file.0 = true;
            }
        }
        let path = |f: FileId| index.paths.path_lossy(f);
        first_few(&mut files, COMMIT_FILES, |x, y| {
            (Reverse(x.0), Reverse(x.1))
                .cmp(&(Reverse(y.0), Reverse(y.1)))
                .then_with(|| path(x.2).cmp(&path(y.2)))
        });
        let files: Vec<CommitFileFact> = files
            .into_iter()
            .map(|(hotspot, churn, file)| {
                let row = heads.get(file.idx()).copied();
                let head = row.and_then(|row| index.head.get(row as usize));
                CommitFileFact {
                    path: path(file),
                    role: roles.role_of(file).word().to_string(),
                    lines: head.map(|h| h.loc),
                    churn,
                    hotspot,
                }
            })
            .collect();
        let has = |role: Role| changed.iter().any(|&f| roles.role_of(f) == role);
        let (newest, after_total) = changing_after(&whole, &changed, c.time);
        let after = newest
            .into_iter()
            .filter_map(|(p, files)| {
                let m = moment(index, &cx, whole.track().commit(index, p)?);
                Some(LaterCommit {
                    sha: m.sha,
                    time: m.time,
                    subject: m.subject,
                    person: m.person,
                    files,
                })
            })
            .collect();
        Some(CommitFacts {
            sha: c.id.to_hex(),
            files,
            files_total: changed.len() as u32,
            hotspots,
            test: if has(Role::Test) {
                CommitTest::With
            } else if has(Role::Code) {
                CommitTest::Without
            } else {
                CommitTest::None
            },
            after,
            after_total,
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::Options;

    use super::*;
    use crate::sections::scripted::{self, id_of, Script, ANCHOR, ANN, BOB, DAY};
    use crate::sections::Fresh;

    fn index() -> Index {
        Script::new()
            .commit(200, ANN, &["src/a.rs", "src/b.rs", "src/c.rs", "src/d.rs"])
            .commits_saying(2, 60, BOB, &["src/a.rs"], "fix: a")
            .commits(3, 50, ANN, &["src/a.rs"])
            .commit(40, BOB, &["src/b.rs", "tests/b.rs"])
            .commit(30, BOB, &["README.md"])
            .lines("src/a.rs", 40)
            .lines("src/b.rs", 90)
            .lines("src/c.rs", 10)
            .lines("src/d.rs", 5)
            .index()
    }

    #[test]
    fn one_file_beside_the_others() {
        let index = index();
        let at = |ago: i64| ANCHOR - ago * DAY;
        let sha = |ago: i64| {
            let c = index.commits.iter().find(|c| c.time == at(ago)).unwrap();
            c.id.to_hex()
        };
        let releases = [
            ("v1.0.0".to_string(), at(60)),
            ("v1.1.0".to_string(), at(50)),
            ("v1.2.0".to_string(), at(40)),
        ];
        let commits = [
            ("v1.0.0".to_string(), sha(60)),
            ("v1.1.0".to_string(), sha(50)),
            ("v1.2.0".to_string(), sha(40)),
        ];
        let input = Input {
            releases: &releases,
            release_commits: &commits,
            ..scripted::input(&index, &[])
        };
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        let ann = Some(id_of(&index, ANN));
        let f = FileFacts::of(&input, &Fresh, &a, "90d", "src/a.rs", ann).unwrap();
        assert_eq!((f.lines, f.longer, f.files), (40, 1, 6));
        assert_eq!((f.churn_rank, f.changed), (Some(1), 4));
        assert_eq!((f.commits, f.fixes), (5, 2));
        assert_eq!((f.repo_commits, f.repo_fixes), (7, 2));
        assert_eq!(f.yours.unwrap().commits, 3);
        let first = f.first.unwrap();
        assert_eq!(
            (first.time, first.person.unwrap().name),
            (at(200), "Ann".into())
        );
        assert_eq!(f.last.unwrap().time, at(48));
        let held = |path: &str| {
            let f = FileFacts::of(&input, &Fresh, &a, "90d", path, None).unwrap();
            f.released.map(|r| (r.since, r.held, r.of))
        };
        assert_eq!(held("src/a.rs"), Some(("v1.0.0".into(), 3, 3)));
        assert_eq!(held("tests/b.rs"), Some(("v1.2.0".into(), 1, 3)));
        assert_eq!(held("README.md"), None);
        assert_eq!(
            FileFacts::of(&input, &Fresh, &a, "90d", "gone.rs", None),
            None
        );
    }

    #[test]
    fn one_commit_and_what_changed_the_same_files_after_it() {
        let index = index();
        let input = scripted::input(&index, &[]);
        let sha = |ago: i64| {
            let time = ANCHOR - ago * DAY;
            let c = index.commits.iter().find(|c| c.time == time).unwrap();
            c.id.to_hex()
        };
        let c = CommitFacts::of(&input, &sha(200)).unwrap();
        assert_eq!((c.files_total, c.after_total), (4, 6));
        assert_eq!(c.test, CommitTest::Without);
        assert_eq!(c.files[0].path, "src/a.rs");
        assert_eq!((c.files[0].churn, c.files[0].lines), (6, Some(40)));
        assert_eq!(c.after[0].sha, sha(40));
        assert_eq!(c.after[0].files, 1);
        let tested = CommitFacts::of(&input, &sha(40)).unwrap();
        assert_eq!((tested.test, tested.after_total), (CommitTest::With, 0));
        let docs = CommitFacts::of(&input, &sha(30)).unwrap();
        assert_eq!(docs.test, CommitTest::None);
        assert_eq!(CommitFacts::of(&input, "abcdef1"), None);
    }
}
