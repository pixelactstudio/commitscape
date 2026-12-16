use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::path::PathBuf;

use clap::Args;
use commitscape_core::{AuthorId, FileId, Index, Oid};
use commitscape_forge::{GitHubClient, Remote};
use commitscape_index::blame::{blame_lines, BlameFile};
use commitscape_index::lines::hunks;
use commitscape_index::{load, BlameSource, GixRepo, RepoSource, TreeChange};
use commitscape_metrics::{is_lockfile, skipped_files, Analysis, Span, ON_MAINLINE};
use commitscape_report::api::{self, PersonRef};
use commitscape_report::sections::active;
use commitscape_report::sections::companion::Companion;
use serde::Serialize;

use crate::format::{render, Format};
use crate::{parse_span, with_accounts, Common, ProgressLine};

pub const CONTEXT_LINES: u32 = 3;

const LOOKED_UP_BEYOND: usize = 3;

#[derive(Args)]
pub struct ReviewArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// The branch or commit the pull request goes into, such as main.
    #[arg(long, value_name = "REV")]
    base: String,

    /// The pull request's last commit.
    #[arg(long, value_name = "REV", default_value = "HEAD")]
    head: String,

    /// The Window whose commits choose reviewers, Hotspots and the files
    /// that usually change together: 30d, 90d, 1y or all.
    #[arg(long, default_value = "1y", value_parser = parse_span)]
    window: Span,

    /// How many reviewers to suggest at most.
    #[arg(long, default_value_t = 3)]
    reviewers: usize,

    /// Print Markdown for a pull request comment, the review's numbers and
    /// lists as a table, or JSON. --json names a file to write the JSON to
    /// as well.
    #[arg(long, value_enum, default_value = "markdown")]
    format: Format,

    /// The pull request author's GitHub login, never suggested.
    #[arg(long, value_name = "LOGIN")]
    author: Option<String>,

    /// Also write the review as JSON to this file.
    #[arg(long, value_name = "FILE")]
    json: Option<PathBuf>,

    #[command(flatten)]
    common: Common,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Review {
    pub base: String,
    pub head: String,
    pub files: u32,
    pub lines: u32,
    pub reviewers: Vec<Reviewer>,
    pub holders: Vec<Holders>,
    #[serde(flatten)]
    pub companion: Companion,
}

/// The Active people other than the author who hold a Hotspot the pull request touches: its owners in the Window.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Holders {
    pub path: String,
    pub people: Vec<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Reviewer {
    pub person: PersonRef,
    pub lines: u32,
    pub commits: u32,
    pub share: f64,
    pub folder: String,
    pub folder_share: f64,
}

fn rounded(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0
}

fn ratio(part: u32, whole: u32) -> f64 {
    if whole == 0 {
        0.0
    } else {
        f64::from(part) / f64::from(whole)
    }
}

fn folder_of(path: &[u8]) -> Vec<u8> {
    match path.iter().rposition(|&b| b == b'/') {
        Some(i) => path.get(..=i).unwrap_or_default().to_vec(),
        None => Vec::new(),
    }
}

fn touched(found: &[(std::ops::Range<u32>, std::ops::Range<u32>)]) -> Vec<(u32, u32)> {
    found
        .iter()
        .map(|(before, _)| {
            if before.is_empty() {
                let from = before.start.saturating_sub(CONTEXT_LINES);
                (from, before.start - from + CONTEXT_LINES)
            } else {
                (before.start, before.end - before.start)
            }
        })
        .collect()
}

fn blamed_lines(
    repo: &GixRepo,
    index: &Index,
    base: Oid,
    changes: &[TreeChange],
) -> anyhow::Result<(HashMap<AuthorId, u32>, u32)> {
    let skipped = skipped_files(index);
    let left_out = |path: &[u8]| {
        is_lockfile(path)
            || index
                .paths
                .get(path)
                .is_some_and(|f| skipped.get(f.idx()).copied().unwrap_or(false))
    };
    let mut files = Vec::new();
    let mut runs = Vec::new();
    for change in changes {
        let Some(before) = change.before else {
            continue;
        };
        if left_out(&change.path) {
            continue;
        }
        let old = repo.blame_blob(before)?;
        let new = match change.after {
            Some(after) => repo.blame_blob(after)?,
            None => Vec::new(),
        };
        let Some(found) = hunks(&old, &new) else {
            continue;
        };
        let lines = touched(&found);
        if lines.is_empty() {
            continue;
        }
        files.push(BlameFile {
            path: change.path.clone(),
            blob: before,
        });
        runs.push(lines);
    }
    let mut by_commit: HashMap<Oid, u32> = HashMap::new();
    blame_lines(
        repo,
        base,
        &files,
        &runs,
        &HashSet::new(),
        &|_, _| true,
        &mut |_, blamed| {
            for (commit, n) in blamed {
                *by_commit.entry(commit).or_default() += n;
            }
        },
    )?;
    let total: u32 = by_commit.values().sum();
    let mut lines: HashMap<AuthorId, u32> = HashMap::new();
    for c in index.commits.iter() {
        if let (Some(&n), Some(author)) = (by_commit.get(&c.id), index.author_of(c)) {
            *lines.entry(author).or_default() += n;
        }
    }
    Ok((lines, total))
}

struct FolderCommits {
    folders: Vec<Vec<u8>>,
    by_person: HashMap<AuthorId, u32>,
    by_folder: Vec<u32>,
    each: HashMap<(usize, AuthorId), u32>,
    total: u32,
}

fn folder_commits(a: &Analysis<'_>, changes: &[TreeChange]) -> FolderCommits {
    let index = a.index();
    let options = a.options();
    let mut folders: Vec<Vec<u8>> = changes.iter().map(|c| folder_of(&c.path)).collect();
    folders.sort_unstable();
    folders.dedup();
    let mut under: HashMap<FileId, Vec<usize>> = HashMap::new();
    let mut out = FolderCommits {
        by_person: HashMap::new(),
        by_folder: vec![0; folders.len()],
        each: HashMap::new(),
        total: 0,
        folders,
    };
    let mut hit: Vec<usize> = Vec::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) {
            continue;
        }
        let Some(person) = a.person_of(c) else {
            continue;
        };
        hit.clear();
        for change in index.changes_of(c) {
            let found = under.entry(change.file).or_insert_with(|| {
                let path = index.paths.path(change.file).unwrap_or_default();
                out.folders
                    .iter()
                    .enumerate()
                    .filter(|(_, f)| path.starts_with(f))
                    .map(|(i, _)| i)
                    .collect()
            });
            hit.extend_from_slice(found);
        }
        hit.sort_unstable();
        hit.dedup();
        if hit.is_empty() {
            continue;
        }
        out.total += 1;
        *out.by_person.entry(person).or_default() += 1;
        for &i in &hit {
            if let Some(n) = out.by_folder.get_mut(i) {
                *n += 1;
            }
            *out.each.entry((i, person)).or_default() += 1;
        }
    }
    out
}

fn newest_commits(index: &Index, people: &[AuthorId]) -> HashMap<AuthorId, Oid> {
    let mut out = HashMap::new();
    for c in index.commits.iter().rev() {
        if out.len() == people.len() {
            break;
        }
        if let Some(author) = index.author_of(c).filter(|a| people.contains(a)) {
            out.entry(author).or_insert(c.id);
        }
    }
    out
}

fn look_up_logins(
    repo: &GixRepo,
    index: &Index,
    people: &[AuthorId],
    logins: &mut HashMap<AuthorId, String>,
) {
    let wanted: Vec<AuthorId> = people
        .iter()
        .copied()
        .filter(|p| !logins.contains_key(p))
        .collect();
    if wanted.is_empty() {
        return;
    }
    let Some(remote) = repo.remote_url().as_deref().and_then(Remote::parse) else {
        return;
    };
    let Some(client) = GitHubClient::from_env() else {
        return;
    };
    let newest = newest_commits(index, &wanted);
    let asked: Vec<(AuthorId, String)> = wanted
        .iter()
        .filter_map(|p| Some((*p, newest.get(p)?.to_hex())))
        .collect();
    let shas: Vec<String> = asked.iter().map(|(_, s)| s.clone()).collect();
    match client.commit_authors(&remote, &shas) {
        Ok(found) => {
            for ((person, _), login) in asked.iter().zip(found) {
                if let Some(login) = login {
                    logins.insert(*person, login);
                }
            }
        }
        Err(e) => eprintln!("commitscape: GitHub was not asked for reviewers' logins: {e}"),
    }
}

fn is_author(index: &Index, person: AuthorId, login: Option<&String>, author: &str) -> bool {
    let author = author.trim().trim_start_matches('@');
    if author.is_empty() {
        return false;
    }
    if login.is_some_and(|l| l.eq_ignore_ascii_case(author)) {
        return true;
    }
    index.authors.get(person).is_some_and(|a| {
        a.email.eq_ignore_ascii_case(author) || a.name.eq_ignore_ascii_case(author)
    })
}

fn over(window: &str) -> &'static str {
    match window {
        "30d" => " in the last 30 days",
        "90d" => " in the last 90 days",
        "1y" => " in the last year",
        _ => "",
    }
}

fn named(person: &PersonRef) -> String {
    match &person.login {
        Some(login) => format!("@{login}"),
        None => person.name.clone(),
    }
}

fn short(id: &str) -> &str {
    id.get(..7).unwrap_or(id)
}

/// A review as the Markdown of a pull request comment: suggested reviewers with why, the Hotspots it touches, the files that usually change with the ones it changes but are left out, and notes on Knowledge Islands, code whose owners are gone and tests that usually change with these files.
pub fn markdown(r: &Review) -> String {
    let mut out = String::from("### commitscape review\n\n**Suggested reviewers**\n\n");
    if r.reviewers.is_empty() {
        out.push_str("No one to suggest: nobody Active wrote the lines this changes or works in its folders.\n");
    }
    for v in &r.reviewers {
        let mut why = Vec::new();
        if v.lines > 0 {
            why.push(format!(
                "wrote {} of the {} lines this changes",
                v.lines, r.lines
            ));
        }
        if v.commits > 0 {
            let place = if v.folder.is_empty() {
                "in the repository".to_string()
            } else {
                format!("under `{}`", v.folder)
            };
            why.push(format!(
                "made {}% of the commits {place}{}",
                (v.folder_share * 100.0).round(),
                over(&r.companion.window)
            ));
        }
        let _ = writeln!(out, "- {}: {}", named(&v.person), why.join(", and "));
    }
    let _ = write!(
        out,
        "\n**Hotspots touched**\n\nChanged files that are large and changed often{}.\n\n",
        over(&r.companion.window)
    );
    if r.companion.hotspots.is_empty() {
        out.push_str("None.\n");
    } else {
        out.push_str("| File | Churn | Lines |\n|---|--:|--:|\n");
        for h in &r.companion.hotspots {
            let _ = writeln!(out, "| `{}` | {} | {} |", h.path, h.churn, h.lines);
        }
    }
    out.push_str("\n**Usually changes with**\n\n");
    if r.companion.missing.is_empty() {
        out.push_str("Nothing left out: no file that usually changes with these is missing.\n");
    }
    for m in &r.companion.missing {
        let _ = writeln!(
            out,
            "- `{}` usually changes with `{}`, which this leaves alone: changed together in {} of its {} commits.",
            m.changed, m.partner, m.together, m.commits
        );
    }
    if !r.companion.notes.is_empty() {
        out.push_str("\n**Notes**\n\n");
        for note in &r.companion.notes {
            let _ = writeln!(out, "- {note}");
        }
    }
    let _ = writeln!(
        out,
        "\n<sub>From the history up to `{}`, for the changes up to `{}`.</sub>",
        short(&r.base),
        short(&r.head)
    );
    out
}

#[allow(clippy::too_many_arguments)]
fn reviewers(
    repo: &GixRepo,
    index: &Index,
    lines: &HashMap<AuthorId, u32>,
    total_lines: u32,
    commits: &FolderCommits,
    active: &HashSet<AuthorId>,
    logins: &mut HashMap<AuthorId, String>,
    author: Option<&str>,
    most: usize,
    offline: bool,
    colours: &HashMap<AuthorId, u8>,
) -> Vec<Reviewer> {
    let mut people: Vec<AuthorId> = lines
        .keys()
        .chain(commits.by_person.keys())
        .copied()
        .filter(|p| !index.authors.is_bot(*p) && active.contains(p))
        .collect();
    people.sort_unstable();
    people.dedup();
    let not_author = |p: AuthorId, logins: &HashMap<AuthorId, String>| match author {
        Some(author) => !is_author(index, p, logins.get(&p), author),
        None => true,
    };
    let score = |p: &AuthorId| {
        ratio(lines.get(p).copied().unwrap_or(0), total_lines)
            + ratio(
                commits.by_person.get(p).copied().unwrap_or(0),
                commits.total,
            )
    };
    let mut ranked: Vec<(AuthorId, f64)> = people
        .into_iter()
        .filter(|p| not_author(*p, logins))
        .map(|p| (p, score(&p)))
        .filter(|(_, s)| *s > 0.0)
        .collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    if !offline {
        let top: Vec<AuthorId> = ranked
            .iter()
            .take(most + LOOKED_UP_BEYOND)
            .map(|r| r.0)
            .collect();
        look_up_logins(repo, index, &top, logins);
    }
    ranked
        .into_iter()
        .filter(|(p, _)| not_author(*p, logins))
        .take(most)
        .map(|(p, s)| {
            let (folder, folder_share) = commits
                .folders
                .iter()
                .enumerate()
                .filter_map(|(i, f)| {
                    let theirs = commits.each.get(&(i, p)).copied()?;
                    let all = commits.by_folder.get(i).copied().unwrap_or(0);
                    Some((f, ratio(theirs, all)))
                })
                .max_by(|a, b| a.1.total_cmp(&b.1).then(a.0.len().cmp(&b.0.len())))
                .map_or((String::new(), 0.0), |(f, share)| {
                    (String::from_utf8_lossy(f).into_owned(), rounded(share))
                });
            Reviewer {
                person: PersonRef {
                    id: p.0,
                    name: index
                        .authors
                        .get(p)
                        .map(|a| a.name.to_string())
                        .unwrap_or_default(),
                    colour: colours.get(&p).copied(),
                    login: logins.get(&p).cloned(),
                },
                lines: lines.get(&p).copied().unwrap_or(0),
                commits: commits.by_person.get(&p).copied().unwrap_or(0),
                share: rounded(s / 2.0),
                folder,
                folder_share,
            }
        })
        .collect()
}

/// `commitscape review`: for the changes between a pull request's merge base and its head, the people best placed to review them, the Hotspots they touch, the files that usually change with them but are left out, and notes on Knowledge Islands, code whose owners are gone and tests left unchanged.
pub fn run(args: ReviewArgs) -> anyhow::Result<()> {
    let repo = GixRepo::open(&args.repo)?;
    let head = repo
        .commit_of(&args.head)
        .map_err(|e| anyhow::anyhow!("--head {}: {e}", args.head))?;
    let base_tip = repo
        .commit_of(&args.base)
        .map_err(|e| anyhow::anyhow!("--base {}: {e}", args.base))?;
    let base = repo.merge_base(base_tip, head)?;
    let changes = repo.changes_between(base, head)?;
    let options = args.common.cache();
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let accounts = with_accounts(&repo, &options, &mut loaded.index, None)?;
    let own = repo.commits_only_in(head, base_tip)?;
    if !own.is_empty() {
        loaded
            .index
            .commits
            .vec_mut()
            .retain(|c| !own.contains(&c.id));
    }
    let index = &loaded.index;
    let mainline: Vec<u8> = match repo.ancestors(&[base_tip])? {
        Some(reached) => index
            .commits
            .iter()
            .map(|c| {
                if reached.contains(&c.id) {
                    ON_MAINLINE
                } else {
                    0
                }
            })
            .collect(),
        None => Vec::new(),
    };
    let anchor = match args.common.anchor {
        Some(anchor) => anchor,
        None => repo.commit_time(base_tip)?,
    };
    let label = args.window.label();
    let a = Analysis::on(
        index,
        &mainline,
        args.window.window(anchor),
        args.common.metrics(),
    );
    let mut logins = api::login_of(&api::logins(index, &accounts));
    let colours = api::colours(index);
    let (lines, total_lines) = blamed_lines(&repo, index, base, &changes)?;
    let commits = folder_commits(&a, &changes);
    let active_people = active(index, &mainline, anchor);
    let suggested = reviewers(
        &repo,
        index,
        &lines,
        total_lines,
        &commits,
        &active_people,
        &mut logins,
        args.author.as_deref(),
        args.reviewers,
        args.common.offline,
        &colours,
    );
    let changed: Vec<String> = changes
        .iter()
        .map(|c| String::from_utf8_lossy(&c.path).into_owned())
        .collect();
    let cx = api::Context {
        window: label,
        colours: &colours,
        releases: &[],
        lines_counted: false,
        login_of: &logins,
        emails: false,
    };
    let alive = |path: &[u8]| repo.has_file(head, path).unwrap_or(false);
    let companion = Companion::of(&a, &cx, &changed, &alive);
    let held: Vec<Vec<AuthorId>> = companion
        .hotspots
        .iter()
        .map(|h| {
            h.owners
                .iter()
                .map(|o| AuthorId(o.person.id))
                .filter(|p| active_people.contains(p) && !index.authors.is_bot(*p))
                .collect()
        })
        .collect();
    if !args.common.offline {
        let wanted: Vec<AuthorId> = held.iter().flatten().copied().collect();
        look_up_logins(&repo, index, &wanted, &mut logins);
    }
    let author = args.author.as_deref();
    let holders = companion
        .hotspots
        .iter()
        .zip(held)
        .map(|(h, people)| Holders {
            path: h.path.clone(),
            people: people
                .into_iter()
                .filter(|p| author.is_none_or(|w| !is_author(index, *p, logins.get(p), w)))
                .map(|p| PersonRef {
                    id: p.0,
                    name: index
                        .authors
                        .get(p)
                        .map(|a| a.name.to_string())
                        .unwrap_or_default(),
                    colour: colours.get(&p).copied(),
                    login: logins.get(&p).cloned(),
                })
                .collect(),
        })
        .collect();
    let review = Review {
        base: base.to_hex(),
        head: head.to_hex(),
        files: changes.len() as u32,
        lines: total_lines,
        reviewers: suggested,
        holders,
        companion,
    };
    let json = serde_json::to_string_pretty(&review)?;
    if let Some(path) = &args.json {
        std::fs::write(path, format!("{json}\n"))?;
    }
    match args.format {
        Format::Markdown => print!("{}", markdown(&review)),
        Format::Table => print!(
            "{}",
            render(
                &serde_json::to_value(&review)?,
                Format::Table,
                &format!("review of {}..{}", short(&review.base), short(&review.head))
            )
        ),
        Format::Json => println!("{json}"),
    }
    Ok(())
}
