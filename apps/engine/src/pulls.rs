use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId, Oid};
use commitscape_metrics::facts::Track;
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::{is_lockfile, looks_generated, Analysis, Span};
use commitscape_report::api::PersonRef;
use commitscape_report::presence::{Lasts, Presence};
use commitscape_report::sections::companion::Companion;
use serde::{Deserialize, Serialize};

use crate::loaded::LoadedPack;
use crate::params::is_js_space;
use crate::view::{compare_text, files_named, joined, lines_of, path_of};

const HOLDERS_KEPT: usize = 6;
const PARTNERS_KEPT: usize = 8;
const PARTNER_TOGETHER: u32 = 3;
const PARTNER_SHARE: f64 = 0.3;
const LANDED_KEPT: usize = 8;
const FILES_KEPT: usize = 300;
const PULL_DIGITS: usize = 7;

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
pub struct Named {
    pub sha: String,
    pub at: i64,
    pub subject: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PullHolder {
    pub person: PersonRef,
    pub files: u32,
    pub commits: u32,
    pub last: i64,
    pub maintainer: bool,
    pub state: Presence,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PullPartner {
    pub path: String,
    pub together: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PullLanded {
    pub sha: String,
    pub at: i64,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub files: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PullFileChange {
    pub path: String,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub head: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PullFileOwner {
    pub path: String,
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
    pub state: Presence,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullInsight {
    pub number: u64,
    pub source: &'static str,
    pub touched: usize,
    pub known: usize,
    pub together: u32,
    pub holders: Vec<PullHolder>,
    pub partners: Vec<PullPartner>,
    pub landed: Vec<PullLanded>,
    pub files: Vec<PullFileChange>,
    pub files_total: usize,
    pub owners: Vec<PullFileOwner>,
    pub companion: Option<Companion>,
}

struct Found {
    known: usize,
    together: u32,
    holders: Vec<PullHolder>,
    partners: Vec<PullPartner>,
    owners: Vec<PullFileOwner>,
}

fn digit_run(bytes: &[u8]) -> usize {
    bytes.iter().take_while(|b| b.is_ascii_digit()).count()
}

fn number(digits: &[u8]) -> Option<u32> {
    std::str::from_utf8(digits).ok()?.parse().ok()
}

fn merged(subject: &str) -> Option<u32> {
    let rest = subject.strip_prefix("Merge pull request #")?.as_bytes();
    let run = digit_run(rest);
    let bounded = rest
        .get(run)
        .is_none_or(|&b| !(b.is_ascii_alphanumeric() || b == b'_'));
    if (1..=PULL_DIGITS).contains(&run) && bounded {
        number(rest.get(..run)?)
    } else {
        None
    }
}

fn squashed(subject: &str) -> Option<u32> {
    let bytes = subject.trim_end_matches(is_js_space).as_bytes();
    let inner = bytes.strip_suffix(b")")?;
    let run = inner
        .iter()
        .rev()
        .take_while(|b| b.is_ascii_digit())
        .count();
    let digits = inner.get(inner.len() - run..)?;
    let before = inner.get(..inner.len() - run)?;
    if (1..=PULL_DIGITS).contains(&run) && before.ends_with(b"(#") {
        number(digits)
    } else {
        None
    }
}

fn last_named(subject: &str) -> Option<u32> {
    let bytes = subject.as_bytes();
    let mut found = None;
    for (at, _) in subject.match_indices("(#") {
        let rest = bytes.get(at + 2..).unwrap_or(&[]);
        let run = digit_run(rest);
        if (1..=PULL_DIGITS).contains(&run) && rest.get(run) == Some(&b')') {
            found = rest.get(..run).and_then(number);
        }
    }
    found
}

/// The pull request a commit's subject names: "Merge pull request #123", "(#123)" at its end, else the last "(#123)" in it.
pub fn pull_of(subject: &str) -> Option<u32> {
    merged(subject)
        .or_else(|| squashed(subject))
        .or_else(|| last_named(subject))
}

fn oid_of(sha: &str) -> Option<Oid> {
    let hex = sha.len() == 40 && sha.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if hex {
        Oid::from_hex(sha)
    } else {
        None
    }
}

struct Landed {
    landed: Vec<PullLanded>,
    files: Vec<String>,
    changes: Vec<PullFileChange>,
}

fn landed_of(held: &LoadedPack, named: &[Named]) -> Landed {
    let pack = &held.pack;
    let index = &pack.index;
    let view = held.view();
    let lines = pack.lines_mainline;
    let mut newest: Vec<&Named> = named.iter().collect();
    newest.sort_by_key(|n| std::cmp::Reverse(n.at));
    newest.truncate(LANDED_KEPT);
    let mut out = Landed {
        landed: Vec::new(),
        files: Vec::new(),
        changes: Vec::new(),
    };
    let mut change_at: HashMap<String, usize> = HashMap::new();
    let starts = held.facts().starts(index);
    for n in newest {
        let at = oid_of(&n.sha).and_then(|_| starts.named(index, &n.sha).next());
        let c = at.and_then(|at| index.commits.get(at));
        let mut touched = 0;
        if let Some(c) = c {
            for ch in index.changes_of(c) {
                let counted = ch
                    .lines()
                    .filter(|_| lines)
                    .map(|l| (u64::from(l.added), u64::from(l.removed)));
                touched += 1;
                let path = path_of(index, ch.file);
                if path.is_empty() {
                    continue;
                }
                out.files.push(path.to_string());
                let known = change_at.get(&*path);
                match known.and_then(|&i| out.changes.get_mut(i)) {
                    Some(held) => {
                        let both = joined(held.added.zip(held.removed), counted);
                        held.added = both.map(|l| l.0);
                        held.removed = both.map(|l| l.1);
                    }
                    None => {
                        change_at.insert(path.to_string(), out.changes.len());
                        out.changes.push(PullFileChange {
                            path: path.to_string(),
                            added: counted.map(|l| l.0),
                            removed: counted.map(|l| l.1),
                            head: view.head(index, ch.file).is_some(),
                        });
                    }
                }
            }
        }
        let sums = c
            .and_then(|c| lines_of(index, c, |_| true))
            .filter(|_| lines);
        out.landed.push(PullLanded {
            sha: n.sha.clone(),
            at: n.at,
            subject: n.subject.clone(),
            person: c.and_then(|c| index.author_of(c)).map(|p| held.person(p)),
            added: sums.map(|s| s.0),
            removed: sums.map(|s| s.1),
            files: touched,
        });
    }
    out
}

/// How many of some commits each person made, in the order they first made one.
fn made_by(people: impl Iterator<Item = AuthorId>) -> Vec<(AuthorId, u32)> {
    let mut out: Vec<(AuthorId, u32)> = Vec::new();
    let mut at: QuickMap<u32, usize> = QuickMap::default();
    for who in people {
        let own = *at.entry(who.0).or_insert_with(|| {
            out.push((who, 0));
            out.len() - 1
        });
        if let Some((_, commits)) = out.get_mut(own) {
            *commits += 1;
        }
    }
    out
}

fn insight_of(held: &LoadedPack, paths: &[String], author: Option<&str>) -> Found {
    let pack = &held.pack;
    let index = &pack.index;
    let view = held.view();
    let asked: Vec<&str> = paths.iter().map(String::as_str).collect();
    let named = files_named(index, &asked);
    let ids: HashSet<FileId> = named.into_iter().flatten().collect();
    if ids.is_empty() {
        return Found {
            known: 0,
            together: 0,
            holders: Vec::new(),
            partners: Vec::new(),
            owners: Vec::new(),
        };
    }
    let facts = held.facts();
    let (track, by_file) = (facts.track(index), facts.by_file(index));
    let counted = |p: u32| track.is_counted(p as usize);
    let maker = |p: u32| {
        let who = track.who.get(p as usize);
        who.and_then(|&w| Track::person(w))
    };
    let mut per_file: HashMap<FileId, Vec<(AuthorId, u32)>> = HashMap::new();
    let mut touched: Vec<u32> = Vec::new();
    for &file in &ids {
        let all = by_file.of(file.idx());
        touched.extend_from_slice(all);
        let mut by = made_by(
            all.iter()
                .filter(|&&p| counted(p))
                .filter_map(|&p| maker(p)),
        );
        if by.is_empty() {
            by = made_by(all.iter().filter_map(|&p| maker(p)));
        }
        if !by.is_empty() {
            per_file.insert(file, by);
        }
    }
    touched.sort_unstable();
    touched.dedup();
    let mut people: HashMap<AuthorId, (u32, i64)> = HashMap::new();
    let mut bulk_people: HashMap<AuthorId, (u32, i64)> = HashMap::new();
    let mut with_them: QuickMap<u32, u32> = QuickMap::default();
    let mut together = 0u32;
    for &p in &touched {
        let by = if counted(p) {
            together += 1;
            for ch in track.changes(index, p as usize) {
                if !ids.contains(&ch.file) {
                    *with_them.entry(ch.file.0).or_insert(0) += 1;
                }
            }
            &mut people
        } else {
            &mut bulk_people
        };
        if let Some(who) = maker(p) {
            let time = track.time.get(p as usize).copied().unwrap_or(0);
            let own = by.entry(who).or_insert((0, 0));
            own.0 += 1;
            own.1 = own.1.max(time);
        }
    }
    for (who, held) in bulk_people {
        people.entry(who).or_insert(held);
    }
    let mine = author.map(str::to_lowercase);
    let is_author = |p: AuthorId| {
        let login = || held.login(p).unwrap_or_default().to_lowercase();
        mine.as_deref().is_some_and(|m| login() == m)
    };
    let mut held_files: HashMap<AuthorId, u32> = HashMap::new();
    for by in per_file.values() {
        let mut top: Option<(AuthorId, u32)> = None;
        for &(p, n) in by {
            if !is_author(p) && top.is_none_or(|(_, best)| n > best) {
                top = Some((p, n));
            }
        }
        if let Some((p, _)) = top {
            *held_files.entry(p).or_insert(0) += 1;
        }
    }
    let lasts = Lasts::of(index, &pack.mainline, pack.anchor);
    let mut owners: Vec<PullFileOwner> = per_file
        .iter()
        .filter_map(|(&f, by)| {
            let total: u32 = by.iter().map(|&(_, n)| n).sum();
            let &(p, n) = by.iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0)))?;
            (total > 0).then(|| PullFileOwner {
                path: path_of(index, f).into_owned(),
                person: held.person(p),
                commits: n,
                share: f64::from(n) / f64::from(total),
                state: lasts.presence(p),
            })
        })
        .collect();
    owners.sort_by(|a, b| compare_text(&a.path, &b.path));
    let mut holders: Vec<PullHolder> = people
        .iter()
        .filter_map(|(&p, &(commits, last))| {
            Some(PullHolder {
                person: held.person(p),
                files: *held_files.get(&p)?,
                commits,
                last,
                maintainer: view.maintainers.contains(&p),
                state: lasts.presence(p),
            })
        })
        .collect();
    let rank = |s: Presence| match s {
        Presence::Active => 0,
        Presence::Quiet => 1,
        Presence::Gone => 2,
    };
    holders.sort_by(|a, b| {
        rank(a.state)
            .cmp(&rank(b.state))
            .then(b.files.cmp(&a.files))
            .then(b.commits.cmp(&a.commits))
            .then(b.last.cmp(&a.last))
            .then(a.person.id.cmp(&b.person.id))
    });
    holders.truncate(HOLDERS_KEPT);
    let mut partners: Vec<PullPartner> = with_them
        .iter()
        .filter(|&(_, &n)| n >= PARTNER_TOGETHER)
        .filter_map(|(&f, &n)| {
            let f = FileId(f);
            let total = by_file.of(f.idx()).iter().filter(|&&p| counted(p)).count() as u32;
            let raw = index.paths.path(f).unwrap_or(&[]);
            let kept = !raw.is_empty()
                && view.head(index, f).is_some()
                && !is_lockfile(raw)
                && !looks_generated(raw)
                && total != 0
                && f64::from(n) / f64::from(total) >= PARTNER_SHARE;
            kept.then(|| PullPartner {
                path: String::from_utf8_lossy(raw).into_owned(),
                together: n,
                commits: total,
            })
        })
        .collect();
    partners.sort_by(|a, b| {
        let share = |p: &PullPartner| f64::from(p.together) / f64::from(p.commits);
        let d = share(b) - share(a);
        d.partial_cmp(&0.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(b.together.cmp(&a.together))
            .then_with(|| compare_text(&a.path, &b.path))
    });
    partners.truncate(PARTNERS_KEPT);
    Found {
        known: ids.len(),
        together,
        holders,
        partners,
        owners,
    }
}

/// A pull request set against the Stored Index, as `pullInsight` worked it out from its files (`own`, empty when none were kept), its author and the commits that name it: who holds its files (Active people first), the files that usually change with them, what those commits changed, and what `commitscape review` says of the same files over the last year: Hotspots touched, partners left out, Knowledge Islands, owners gone and tests left unchanged.
pub fn insight(
    held: &LoadedPack,
    number: u64,
    own: &[String],
    author: Option<&str>,
    named: &[Named],
) -> PullInsight {
    let landed = landed_of(held, named);
    let paths: Vec<String> = if own.is_empty() {
        let mut seen = HashSet::new();
        landed
            .files
            .iter()
            .filter(|p| seen.insert(p.as_str()))
            .cloned()
            .collect()
    } else {
        own.to_vec()
    };
    let source = if !own.is_empty() {
        "kept"
    } else if !paths.is_empty() {
        "commit"
    } else {
        "none"
    };
    let told = insight_of(held, &paths, author);
    let mut ranked = landed.changes;
    let size = |c: &PullFileChange| c.added.unwrap_or(0) + c.removed.unwrap_or(0);
    ranked.sort_by(|a, b| {
        size(b)
            .cmp(&size(a))
            .then_with(|| compare_text(&a.path, &b.path))
    });
    let files_total = ranked.len();
    ranked.truncate(FILES_KEPT);
    let companion = (!paths.is_empty()).then(|| {
        let pack = &held.pack;
        let index = &pack.index;
        let view = held.view();
        let a = Analysis::on(
            index,
            &pack.mainline,
            Span::Year.window(pack.anchor),
            pack.options,
        );
        let alive = |p: &[u8]| {
            let path = std::str::from_utf8(p).ok();
            path.is_some_and(|p| view.live_file(index, p).is_some())
        };
        Companion::of(&a, &held.context(Span::Year.label()), &paths, &alive)
    });
    PullInsight {
        number,
        source,
        touched: paths.len(),
        known: told.known,
        together: told.together,
        holders: told.holders,
        partners: told.partners,
        landed: landed.landed,
        files: ranked,
        files_total,
        owners: told.owners,
        companion,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_subject_names_a_pull_request_as_the_site_reads_it() {
        assert_eq!(pull_of("Merge pull request #12 from a/b"), Some(12));
        assert_eq!(pull_of("Merge pull request #12a"), None);
        assert_eq!(pull_of("Merge pull request #12345678"), None);
        assert_eq!(pull_of("feat: thing (#345)"), Some(345));
        assert_eq!(pull_of("feat: thing (#345) \u{a0}"), Some(345));
        assert_eq!(pull_of("fix (#7) and (#8) then more"), Some(8));
        assert_eq!(pull_of("fix (#12345678)"), None);
        assert_eq!(pull_of("(#1)(#2) x"), Some(2));
        assert_eq!(pull_of("nothing #4"), None);
        assert_eq!(pull_of("Merge pull request #9_x (#3)"), Some(3));
    }
}
