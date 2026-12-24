use std::collections::HashSet;

use commitscape_core::{AuthorId, CommitMeta, FileId, Index};
use commitscape_metrics::{role_of, Analysis, Role, Window};
use serde::Serialize;

use super::ground::{counted, written, Axis, Counted, Group, Groups, Tally};
use super::releases::commit_named;
use super::risk::{hot, Periods};
use super::waiting::Shipping;
use super::Input;
use crate::api::{file_named, role_word, Context, PersonRef};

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
        a: &Analysis<'_>,
        label: &str,
        path: &str,
        reader: Option<AuthorId>,
    ) -> Option<FileFacts> {
        let index = input.index;
        let file = file_named(index, path)?;
        let head = written(index).find(|h| h.file == file)?;
        let cx = input.context(label);
        let axis = Axis::of(a);
        let mut groups = Groups::new(index);
        groups.list.push(Group::default());
        groups.put(file, 0);
        let found = groups.tally(a, &axis, None);
        let tally = found.groups.first()?;
        let theirs = reader.map(|id| groups.tally(a, &axis, Some(id)));
        let churn = a.churn_of(file);
        let (mut files, mut longer, mut changed, mut busier) = (0u32, 0u32, 0u32, 0u32);
        for h in written(index) {
            files += 1;
            longer += u32::from(h.loc > head.loc);
            let n = a.churn_of(h.file);
            changed += u32::from(n > 0);
            busier += u32::from(n > churn);
        }
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(a.window().to),
            input.options,
        );
        let touching = || {
            whole
                .window_commits()
                .filter(|c| !c.is_merge())
                .filter(|c| index.changes_of(c).iter().any(|ch| ch.file == file))
        };
        let first = touching().next();
        Some(FileFacts {
            window: label.to_string(),
            path: path.to_string(),
            periods: axis.told(),
            lines: head.loc,
            longer,
            files,
            hotspot: hot(a).found.iter().any(|h| h.file == file),
            churn_rank: (churn > 0).then_some(busier + 1),
            changed,
            commits: tally.commits,
            counts: tally.counts.clone(),
            fixes: tally.fixes,
            repo_commits: found.commits,
            repo_fixes: found.fixes,
            first: first.map(|c| moment(index, &cx, c)),
            last: touching().next_back().map(|c| moment(index, &cx, c)),
            released: first
                .and_then(|c| Shipping::of(input)?.holding(input, c))
                .map(|(since, held, of)| FileReleased { since, held, of }),
            yours: theirs
                .as_ref()
                .and_then(|t| t.groups.first())
                .map(Tally::counted),
        })
    }
}

impl CommitFacts {
    /// What stands around one commit: the files it changed with their Churn over the last 365 days and whether each is a Hotspot of them, those first, whether a test changed with its code, and the commits on the Mainline that changed the same files after it, newest first. None for a sha the history does not hold.
    pub fn of(input: &Input<'_>, sha: &str) -> Option<CommitFacts> {
        let index = input.index;
        let c = index.commits.get(commit_named(index, sha)?)?;
        let cx = input.context("1y");
        let year = Analysis::on(
            index,
            input.mainline,
            Window::last(365, input.anchor),
            input.options,
        );
        let hot: HashSet<FileId> = hot(&year).found.iter().map(|h| h.file).collect();
        let changed: HashSet<FileId> = index.changes_of(c).iter().map(|ch| ch.file).collect();
        let lines: std::collections::HashMap<FileId, u32> = index
            .head
            .iter()
            .filter(|h| changed.contains(&h.file))
            .map(|h| (h.file, h.loc))
            .collect();
        let mut files: Vec<CommitFileFact> = changed
            .iter()
            .map(|&file| {
                let path = index.paths.path(file).unwrap_or_default();
                CommitFileFact {
                    path: String::from_utf8_lossy(path).into_owned(),
                    role: role_word(path),
                    lines: lines.get(&file).copied(),
                    churn: year.churn_of(file),
                    hotspot: hot.contains(&file),
                }
            })
            .collect();
        files.sort_by(|x, y| {
            y.hotspot
                .cmp(&x.hotspot)
                .then(y.churn.cmp(&x.churn))
                .then_with(|| x.path.cmp(&y.path))
        });
        let has = |role: Role| {
            changed
                .iter()
                .any(|&f| index.paths.path(f).is_some_and(|p| role_of(p) == role))
        };
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let mut after: Vec<LaterCommit> = Vec::new();
        let mut after_total = 0;
        for d in whole
            .window_commits()
            .rev()
            .take_while(|d| d.time > c.time)
            .filter(|d| counted(&whole, d))
        {
            let same = index
                .changes_of(d)
                .iter()
                .filter(|ch| changed.contains(&ch.file))
                .count() as u32;
            if same == 0 {
                continue;
            }
            after_total += 1;
            if after.len() < AFTER {
                let m = moment(index, &cx, d);
                after.push(LaterCommit {
                    sha: m.sha,
                    time: m.time,
                    subject: m.subject,
                    person: m.person,
                    files: same,
                });
            }
        }
        let files_total = files.len() as u32;
        let hotspots = files.iter().filter(|f| f.hotspot).count() as u32;
        files.truncate(COMMIT_FILES);
        Some(CommitFacts {
            sha: c.id.to_hex(),
            files,
            files_total,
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
        let f = FileFacts::of(&input, &a, "90d", "src/a.rs", ann).unwrap();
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
            let f = FileFacts::of(&input, &a, "90d", path, None).unwrap();
            f.released.map(|r| (r.since, r.held, r.of))
        };
        assert_eq!(held("src/a.rs"), Some(("v1.0.0".into(), 3, 3)));
        assert_eq!(held("tests/b.rs"), Some(("v1.2.0".into(), 1, 3)));
        assert_eq!(held("README.md"), None);
        assert_eq!(FileFacts::of(&input, &a, "90d", "gone.rs", None), None);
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
