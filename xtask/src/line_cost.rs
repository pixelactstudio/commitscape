use std::collections::HashSet;
use std::path::Path;
use std::time::Instant;

use anyhow::{Context, Result};
use commitscape_core::Oid;
use commitscape_index::hunks::Answer;
use commitscape_index::{line_pass, load, CacheOptions, GixRepo, LinePlan, RepoSource};

pub fn run(path: &Path, newest: Option<usize>, verify: bool) -> Result<()> {
    let source = GixRepo::open(path)?;
    let cache = crate::workspace_root()
        .join("target")
        .join("bench-cache")
        .join("line-cost");
    let options = CacheOptions {
        root: Some(cache),
        key: None,
    };
    let mut loaded = load(&source, &options, &mut |_| {}).context("loading the index")?;
    let trail = loaded.trail(&source, &options)?;
    let index = loaded.index;
    let mut commits: Vec<_> = index
        .commits
        .iter()
        .rev()
        .filter(|c| !c.is_merge())
        .map(|c| (c.id, c.changes_len))
        .collect();
    let all = commits.len();
    if let Some(n) = newest {
        commits.truncate(n);
    }
    if verify {
        return compare_with_git(path, &source, &commits);
    }
    let bulk = |n: u32| n > 50;
    let (small, big): (Vec<_>, Vec<_>) = commits.iter().partition(|(_, n)| !bulk(*n));
    for (label, set) in [
        ("commits of 50 files or fewer", small),
        ("Bulk Commits", big),
    ] {
        let ids: HashSet<Oid> = set.iter().map(|(id, _)| *id).collect();
        let plan = LinePlan {
            skip_commits: index.commits.iter().map(|c| !ids.contains(&c.id)).collect(),
            trail: Some(trail.clone()),
            ..LinePlan::default()
        };
        let started = Instant::now();
        let pass = line_pass(&source, &index, &plan, None, &mut |_, _| {})?;
        let took = started.elapsed();
        let (mut changes, mut lines, mut uncounted, mut locks) = (0u64, 0u64, 0u64, 0u64);
        for c in index.commits.iter().filter(|c| ids.contains(&c.id)) {
            let counted = pass.lines.get(c.changes()).unwrap_or_default();
            for (change, delta) in index.changes_of(c).iter().zip(counted) {
                changes += 1;
                match delta {
                    Some(d) => lines += u64::from(d.added) + u64::from(d.removed),
                    None => uncounted += 1,
                }
                let path = index.paths.path(change.file).unwrap_or_default();
                let name = path.rsplit(|&b| b == b'/').next().unwrap_or(path);
                if name.ends_with(b".lock")
                    || name.ends_with(b"-lock.json")
                    || name == b"pnpm-lock.yaml"
                {
                    locks += 1;
                }
            }
        }
        println!(
            "{label}: {} commits, {changes} changes ({locks} to lockfiles), {lines} lines, {uncounted} not counted, {:.1}s, {:.0} commits/s",
            ids.len(),
            took.as_secs_f64(),
            ids.len() as f64 / took.as_secs_f64().max(1e-9)
        );
    }
    println!("non-merge commits in all of history: {all}");
    Ok(())
}

fn compare_with_git(
    path: &Path,
    source: &GixRepo,
    commits: &[(commitscape_core::Oid, u32)],
) -> Result<()> {
    let ids: Vec<_> = commits.iter().map(|(id, _)| *id).collect();
    let ours = |id: Oid, parent: Option<Oid>, path: &[u8]| -> Result<Option<(u32, u32)>> {
        let (then, now) = (parent.map(|p| (p, path)), Some((id, path)));
        for (before, after) in [(then, now), (None, now), (then, None)] {
            match source.compare_at(before, after)?.get(0) {
                Answer::Missing => {}
                Answer::Hunks(hunks) => {
                    let d = hunks.delta();
                    return Ok(Some((d.added, d.removed)));
                }
                _ => return Ok(None),
            }
        }
        Ok(None)
    };
    let (mut same, mut differ, mut uncounted) = (0, 0, 0);
    let (mut git_total, mut our_total) = (0u64, 0u64);
    let mut shown = 0;
    for id in &ids {
        let parents = source.parents_of(&[*id])?.pop().flatten();
        let parent = parents.and_then(|p| p.first().map(|p| p.0));
        let out = std::process::Command::new("git")
            .arg("-C")
            .arg(path)
            .args([
                "show",
                "--numstat",
                "--no-renames",
                "--diff-algorithm=myers",
                "--format=",
            ])
            .arg(id.to_string())
            .output()?;
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let mut parts = line.splitn(3, '\t');
            let (Some(a), Some(r), Some(p)) = (parts.next(), parts.next(), parts.next()) else {
                continue;
            };
            let mine = ours(*id, parent, p.as_bytes())?;
            if let (Ok(a), Ok(r), Some(d)) = (a.parse::<u64>(), r.parse::<u64>(), mine) {
                git_total += a + r;
                our_total += u64::from(d.0) + u64::from(d.1);
            }
            match (a.parse::<u32>(), r.parse::<u32>(), mine) {
                (Ok(a), Ok(r), Some(d)) if d == (a, r) => same += 1,
                (_, _, None) => uncounted += 1,
                (a, r, mine) => {
                    differ += 1;
                    if shown < 15 {
                        shown += 1;
                        println!("{id} {p}: git {a:?}/{r:?}, ours {mine:?}");
                    }
                }
            }
        }
    }
    println!("same as git: {same}, different: {differ}, not counted by us: {uncounted}");
    println!(
        "lines changed where both counted: git {git_total}, ours {our_total} ({:+.2}%)",
        100.0 * (our_total as f64 - git_total as f64) / (git_total.max(1) as f64)
    );
    Ok(())
}
