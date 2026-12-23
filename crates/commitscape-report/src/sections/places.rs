use std::collections::{HashMap, HashSet};

use commitscape_core::{FileId, Index};
use commitscape_metrics::{skipped_files, Analysis};

use super::ground::{counted, written, Group, Groups};

pub const PLACES_MAX: usize = 10;

pub const PLACES_LEAST: usize = 8;

pub const SPLIT_SHARE: f64 = 0.25;

pub const SPLIT_LEAST_SHARE: f64 = 0.1;

pub const CARRIES: f64 = 0.03;

pub const TINY: f64 = 0.01;

const INTO_KID: f64 = 0.9;

const IN_KIDS: f64 = 0.6;

const STEPS: usize = 4;

const COVER: f64 = 0.7;

const NONE: u32 = u32::MAX;

fn at<T: Copy + Default>(of: &[T], i: u32) -> T {
    of.get(i as usize).copied().unwrap_or_default()
}

fn is_dot(dir: &[u8]) -> bool {
    let name = dir.strip_suffix(b"/").unwrap_or(dir);
    let last = name.iter().rposition(|&b| b == b'/').map_or(0, |n| n + 1);
    name.get(last).copied() == Some(b'.')
}

struct Dirs<'i> {
    names: Vec<&'i [u8]>,
    parent: Vec<u32>,
    kids: Vec<Vec<u32>>,
    held: Vec<bool>,
    of_file: Vec<u32>,
}

impl<'i> Dirs<'i> {
    fn dir(&mut self, name: &'i [u8], seen: &mut HashMap<&'i [u8], u32>) -> u32 {
        if let Some(&id) = seen.get(name) {
            return id;
        }
        let inner = name.strip_suffix(b"/").unwrap_or(name);
        let parent = match inner.iter().rposition(|&b| b == b'/') {
            Some(cut) => match name.get(..=cut) {
                Some(up) => self.dir(up, seen),
                None => 0,
            },
            None => 0,
        };
        let id = self.names.len() as u32;
        self.names.push(name);
        self.parent.push(parent);
        self.kids.push(Vec::new());
        self.held.push(false);
        if let Some(k) = self.kids.get_mut(parent as usize) {
            k.push(id);
        }
        seen.insert(name, id);
        id
    }

    fn of(index: &'i Index) -> Dirs<'i> {
        let skipped = skipped_files(index);
        let mut dirs = Dirs {
            names: vec![<&[u8]>::default()],
            parent: vec![NONE],
            kids: vec![Vec::new()],
            held: vec![true],
            of_file: vec![NONE; index.paths.len()],
        };
        let mut seen: HashMap<&'i [u8], u32> = HashMap::new();
        for i in 0..index.paths.len() {
            if skipped.get(i).copied().unwrap_or(true) {
                continue;
            }
            let Some(path) = index.paths.path(FileId(i as u32)) else {
                continue;
            };
            let id = match path.iter().rposition(|&b| b == b'/') {
                Some(cut) => match path.get(..=cut) {
                    Some(dir) => dirs.dir(dir, &mut seen),
                    None => continue,
                },
                None => 0,
            };
            if let Some(slot) = dirs.of_file.get_mut(i) {
                *slot = id;
            }
        }
        for h in written(index) {
            let mut d = at(&dirs.of_file, h.file.0);
            while d != NONE && d != 0 {
                match dirs.held.get_mut(d as usize) {
                    Some(held) if !*held => *held = true,
                    _ => break,
                }
                d = at(&dirs.parent, d);
            }
        }
        dirs
    }

    fn len(&self) -> usize {
        self.names.len()
    }
}

struct Work {
    commits: Vec<u32>,
    inside: Vec<u32>,
    total: u32,
}

fn work(a: &Analysis<'_>, dirs: &Dirs<'_>) -> Work {
    let index = a.index();
    let n = dirs.len();
    let mut out = Work {
        commits: vec![0; n],
        inside: vec![0; n],
        total: 0,
    };
    let mut any = vec![0u32; n];
    let mut deep = vec![0u32; n];
    for (stamp, c) in a
        .window_commits()
        .filter(|c| counted(a, c))
        .zip(1u32..)
        .map(|(c, s)| (s, c))
    {
        out.total += 1;
        for ch in index.changes_of(c) {
            let d = at(&dirs.of_file, ch.file.0);
            if d == NONE || d == 0 {
                continue;
            }
            let mut x = d;
            while x != 0 && x != NONE && at(&any, x) != stamp {
                if let Some(s) = any.get_mut(x as usize) {
                    *s = stamp;
                }
                if let Some(w) = out.commits.get_mut(x as usize) {
                    *w += 1;
                }
                x = at(&dirs.parent, x);
            }
            let mut x = at(&dirs.parent, d);
            while x != 0 && x != NONE && at(&deep, x) != stamp {
                if let Some(s) = deep.get_mut(x as usize) {
                    *s = stamp;
                }
                if let Some(w) = out.inside.get_mut(x as usize) {
                    *w += 1;
                }
                x = at(&dirs.parent, x);
            }
        }
    }
    out
}

pub struct Places {
    pub groups: Groups,
    pub count: usize,
    pub rest: u32,
}

struct Choosing<'d, 'i> {
    dirs: &'d Dirs<'i>,
    work: &'d Work,
}

impl Choosing<'_, '_> {
    fn weight(&self, d: u32) -> u32 {
        at(&self.work.commits, d)
    }

    fn by_weight(&self, x: u32, y: u32) -> std::cmp::Ordering {
        self.weight(y).cmp(&self.weight(x)).then_with(|| {
            self.dirs
                .names
                .get(x as usize)
                .cmp(&self.dirs.names.get(y as usize))
        })
    }

    fn kids(&self, d: u32) -> Vec<u32> {
        let mut kids: Vec<u32> = self
            .dirs
            .kids
            .get(d as usize)
            .into_iter()
            .flatten()
            .copied()
            .filter(|&k| {
                at(&self.dirs.held, k)
                    && self.weight(k) > 0
                    && !self.dirs.names.get(k as usize).is_some_and(|n| is_dot(n))
            })
            .collect();
        kids.sort_by(|&x, &y| self.by_weight(x, y));
        kids
    }

    fn split(&self, d: u32, steps: usize) -> Option<Vec<u32>> {
        if steps > STEPS {
            return None;
        }
        let whole = self.weight(d);
        let kids = self.kids(d);
        let top = *kids.first()?;
        if f64::from(at(&self.work.inside, d)) < IN_KIDS * f64::from(whole) {
            return None;
        }
        if kids.len() == 1 || f64::from(self.weight(top)) >= INTO_KID * f64::from(whole) {
            return self.split(top, steps + 1);
        }
        Some(kids)
    }

    fn fit(&self, kids: Vec<u32>, room: usize) -> Option<Vec<u32>> {
        let total = f64::from(self.work.total.max(1));
        let carrying: Vec<u32> = kids
            .iter()
            .copied()
            .filter(|&k| f64::from(self.weight(k)) / total >= CARRIES)
            .collect();
        if carrying.len() <= room {
            return Some(kids);
        }
        if room < 2 {
            return None;
        }
        let kept: Vec<u32> = carrying.into_iter().take(room).collect();
        let whole: u32 = kids.iter().map(|&k| self.weight(k)).sum();
        let held: u32 = kept.iter().map(|&k| self.weight(k)).sum();
        (f64::from(held) >= COVER * f64::from(whole)).then_some(kept)
    }

    fn choose(&self) -> Vec<u32> {
        let total = f64::from(self.work.total.max(1));
        let share = |d: u32| f64::from(self.weight(d)) / total;
        let mut chosen = self.kids(0);
        let mut stuck: HashSet<u32> = HashSet::new();
        loop {
            let carrying = chosen.iter().filter(|&&d| share(d) >= CARRIES).count();
            let mut order: Vec<u32> = chosen
                .iter()
                .copied()
                .filter(|d| !stuck.contains(d))
                .collect();
            order.sort_by(|&x, &y| self.by_weight(x, y));
            let mut progress = false;
            for d in order {
                let s = share(d);
                let wants = s > SPLIT_SHARE || (carrying < PLACES_LEAST && s > SPLIT_LEAST_SHARE);
                if !wants {
                    break;
                }
                let room = (PLACES_MAX + 1).saturating_sub(carrying);
                match self.split(d, 0).and_then(|kids| self.fit(kids, room)) {
                    Some(kids) => {
                        chosen.retain(|&c| c != d);
                        chosen.extend(kids);
                        progress = true;
                        break;
                    }
                    None => {
                        stuck.insert(d);
                    }
                }
            }
            if !progress {
                break;
            }
        }
        chosen.sort_by(|&x, &y| self.by_weight(x, y));
        let largest = chosen.first().copied();
        chosen.retain(|&d| Some(d) == largest || share(d) > TINY);
        chosen.truncate(PLACES_MAX);
        chosen
    }
}

impl Places {
    /// The folders a Window's work is told in, busiest first: a folder with too large a share of the counted commits is split into the folders inside it until eight to ten places carry the work. Dot folders, tiny ones and those past ten share a last group.
    pub fn of(a: &Analysis<'_>, hot: &HashSet<FileId>) -> Places {
        let index = a.index();
        let dirs = Dirs::of(index);
        let work = work(a, &dirs);
        let chosen = Choosing {
            dirs: &dirs,
            work: &work,
        }
        .choose();
        let n = dirs.len();
        let mut owner = vec![NONE; n];
        for (i, &d) in chosen.iter().enumerate() {
            if let Some(slot) = owner.get_mut(d as usize) {
                *slot = i as u32;
            }
        }
        let mut above = vec![false; n];
        for &d in &chosen {
            let mut x = at(&dirs.parent, d);
            while x != NONE && x != 0 && !at(&above, x) {
                if let Some(s) = above.get_mut(x as usize) {
                    *s = true;
                }
                x = at(&dirs.parent, x);
            }
        }
        let mut leftover: Vec<u32> = Vec::new();
        let mut family: Vec<u32> = vec![0];
        family.extend((1..n as u32).filter(|&d| at(&above, d)));
        for &up in &family {
            for &k in dirs.kids.get(up as usize).into_iter().flatten() {
                if at(&dirs.held, k) && at(&owner, k) == NONE && !at(&above, k) {
                    leftover.push(k);
                }
            }
        }
        let rest_at = chosen.len() as u32;
        let leftover_set: HashSet<u32> = leftover.iter().copied().collect();
        let mut groups = Groups::new(index);
        for &d in &chosen {
            groups.list.push(Group {
                path: dirs.names.get(d as usize).copied().unwrap_or(&[]).to_vec(),
                ..Group::default()
            });
        }
        if !leftover.is_empty() {
            groups.list.push(Group::default());
        }
        let mut resolved: HashMap<u32, u32> = HashMap::new();
        for i in 0..index.paths.len() {
            let mut d = at(&dirs.of_file, i as u32);
            if d == NONE || d == 0 {
                continue;
            }
            let mut walked: Vec<u32> = Vec::new();
            let found = loop {
                if let Some(&r) = resolved.get(&d) {
                    break r;
                }
                if at(&owner, d) != NONE {
                    break at(&owner, d);
                }
                if leftover_set.contains(&d) {
                    break rest_at;
                }
                walked.push(d);
                d = at(&dirs.parent, d);
                if d == NONE || d == 0 {
                    break NONE;
                }
            };
            for w in walked {
                resolved.insert(w, found);
            }
            if found != NONE {
                groups.put(FileId(i as u32), found as usize);
            }
        }
        groups.measure(a, hot);
        Places {
            count: chosen.len(),
            rest: leftover.len() as u32,
            groups,
        }
    }

    pub fn folders(&self) -> u32 {
        self.count as u32 + self.rest
    }

    pub fn name(&self, place: usize) -> Option<String> {
        (place < self.count)
            .then(|| self.groups.list.get(place).map(Group::name))
            .flatten()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{Script, ANCHOR, ANN, BOB};

    fn names(places: &Places) -> Vec<String> {
        (0..places.count).filter_map(|p| places.name(p)).collect()
    }

    fn places(index: &Index) -> Places {
        let a = Analysis::new(index, Window::all(ANCHOR), Options::default());
        Places::of(&a, &HashSet::new())
    }

    #[test]
    fn a_folder_with_most_of_the_work_is_split_into_the_folders_inside_it() {
        let mut script = Script::new();
        for n in 0..12 {
            script = script
                .commit(100 - n, ANN, &["apps/web/a.rs"])
                .commit(100 - n, ANN, &["apps/server/a.rs"])
                .commit(100 - n, BOB, &["apps/server/b.rs"]);
        }
        let index = script
            .commits(4, 30, BOB, &["packages/core/a.rs"])
            .commits(2, 20, BOB, &["docs/a.rs"])
            .commit(9, ANN, &[".github/ci.rs"])
            .index();
        let p = places(&index);
        assert_eq!(
            names(&p),
            ["apps/server/", "apps/web/", "packages/", "docs/"]
        );
    }

    #[test]
    fn a_folder_whose_work_is_in_its_own_files_is_not_split() {
        let mut script = Script::new();
        for n in 0..20 {
            script = script.commit(100 - n, ANN, &["src/main.rs"]);
        }
        let index = script
            .commits(3, 50, BOB, &["src/bin/a.rs"])
            .commits(2, 40, BOB, &["tests/a.rs"])
            .index();
        let p = places(&index);
        assert_eq!(names(&p), ["src/", "tests/"]);
    }

    #[test]
    fn a_folder_that_holds_all_of_another_stands_for_it() {
        let mut script = Script::new();
        for n in 0..12 {
            script = script
                .commit(100 - n, ANN, &["app/src/routes/a.rs"])
                .commit(100 - n, BOB, &["app/src/views/a.rs"])
                .commit(100 - n, BOB, &["app/src/lib/a.rs"]);
        }
        let index = script.commits(2, 20, BOB, &["docs/a.rs"]).index();
        let p = places(&index);
        assert_eq!(
            names(&p),
            ["app/src/lib/", "app/src/routes/", "app/src/views/", "docs/"]
        );
    }

    #[test]
    fn dot_folders_and_tiny_ones_share_the_last_group_and_every_commit_counts_once_in_a_place() {
        let mut script = Script::new();
        for n in 0..99 {
            script = script.commit(100 - n, ANN, &["a/x.rs"]);
        }
        let index = script
            .commits(6, 40, BOB, &["b/x.rs"])
            .commit(9, ANN, &[".github/ci.rs"])
            .commit(8, ANN, &["tiny/x.rs"])
            .commit(8, ANN, &["a/x.rs", "b/x.rs"])
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let p = Places::of(&a, &HashSet::new());
        assert_eq!(names(&p), ["a/", "b/"]);
        assert_eq!(p.rest, 2);
        assert_eq!(p.folders(), 4);
        let tally = p
            .groups
            .tally(&a, &crate::sections::ground::Axis::of(&a), None);
        assert_eq!(tally.groups.len(), 3);
        assert_eq!(tally.groups[0].commits, 100);
        assert_eq!(tally.groups[1].commits, 7);
        assert_eq!(tally.groups[2].commits, 2);
        assert_eq!(tally.commits, 108);
    }

    #[test]
    fn a_split_that_would_make_too_many_places_keeps_the_busiest_folders_inside_and_the_rest_in_the_last_group(
    ) {
        let mut script = Script::new();
        for n in 0..14 {
            let path = format!("apps/p{n:02}/a.rs");
            for k in 0..8 {
                script = script.commit(100 - n - k, ANN, &[path.as_str()]);
            }
        }
        let index = script.commits(2, 5, BOB, &["docs/a.rs"]).index();
        let p = places(&index);
        assert_eq!(p.count, PLACES_MAX);
        assert_eq!(p.rest, 5);
        assert!(names(&p).iter().all(|n| n.starts_with("apps/p")));
    }
}
