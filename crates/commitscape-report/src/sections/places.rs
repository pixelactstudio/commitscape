use std::collections::HashSet;

use commitscape_core::Index;
use commitscape_metrics::Analysis;

use super::dirs::{Dirs, Touch};
use super::ground::{Group, Groups};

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

fn is_dot(dir: &[u8]) -> bool {
    let name = dir.strip_suffix(b"/").unwrap_or(dir);
    let last = name.iter().rposition(|&b| b == b'/').map_or(0, |n| n + 1);
    name.get(last).copied() == Some(b'.')
}

pub struct Places {
    pub groups: Groups,
    pub count: usize,
    pub rest: u32,
    pub numbers: Vec<u32>,
}

struct Choosing<'c> {
    index: &'c Index,
    a: &'c Analysis<'c>,
    dirs: &'c Dirs,
    total: u32,
}

impl Choosing<'_> {
    fn weight(&self, d: u32) -> u32 {
        self.touched(Touch::Counted, d)
    }

    fn inside(&self, d: u32) -> u32 {
        self.weight(d) - self.touched(Touch::Alone, d)
    }

    fn touched(&self, touch: Touch, d: u32) -> u32 {
        self.dirs.touched(touch, d, self.a.span()).len() as u32
    }

    fn by_weight(&self, x: u32, y: u32) -> std::cmp::Ordering {
        let path = |d| self.dirs.path(self.index, d);
        self.weight(y)
            .cmp(&self.weight(x))
            .then_with(|| path(x).cmp(path(y)))
    }

    fn kids(&self, d: u32) -> Vec<u32> {
        let mut kids: Vec<u32> = self
            .dirs
            .held_kids(d)
            .filter(|&k| self.weight(k) > 0 && !is_dot(self.dirs.path(self.index, k)))
            .collect();
        kids.sort_by_cached_key(|&k| std::cmp::Reverse(self.weight(k)));
        kids
    }

    fn split(&self, d: u32, steps: usize) -> Option<Vec<u32>> {
        if steps > STEPS {
            return None;
        }
        let whole = self.weight(d);
        let kids = self.kids(d);
        let top = *kids.first()?;
        if f64::from(self.inside(d)) < IN_KIDS * f64::from(whole) {
            return None;
        }
        if kids.len() == 1 || f64::from(self.weight(top)) >= INTO_KID * f64::from(whole) {
            return self.split(top, steps + 1);
        }
        Some(kids)
    }

    fn fit(&self, kids: Vec<u32>, room: usize) -> Option<Vec<u32>> {
        let total = f64::from(self.total.max(1));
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
        let total = f64::from(self.total.max(1));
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
    pub fn of(a: &Analysis<'_>) -> Places {
        let index = a.index();
        let dirs = Dirs::of(a);
        let chosen = Choosing {
            index,
            a,
            dirs: &dirs,
            total: a.commits().counted as u32,
        }
        .choose();
        let above: HashSet<u32> = chosen.iter().flat_map(|&d| dirs.up(d).skip(1)).collect();
        let named: HashSet<u32> = chosen.iter().copied().collect();
        let mut leftover: Vec<u32> = above
            .iter()
            .chain(above.is_empty().then_some(&0))
            .flat_map(|&up| dirs.held_kids(up))
            .filter(|k| !named.contains(k) && !above.contains(k))
            .collect();
        leftover.sort_unstable();
        let mut groups = Groups::new(dirs.clone());
        let none = Default::default();
        for &d in &chosen {
            groups.push_folders(dirs.path(index, d), vec![d], &none);
        }
        let rest = leftover.len() as u32;
        if rest > 0 {
            groups.push_folders(&[], leftover, &none);
        }
        Places {
            count: chosen.len(),
            rest,
            groups,
            numbers: dirs.spread_down(chosen.into_iter().zip(0..)),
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
        Places::of(&a)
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
        let p = Places::of(&a);
        assert_eq!(names(&p), ["a/", "b/"]);
        assert_eq!(p.rest, 2);
        assert_eq!(p.folders(), 4);
        let axis = crate::sections::ground::Axis::of(&a);
        let found = p.groups.tallies(&a, &axis, &[0, 1, 2]);
        assert_eq!(p.groups.list.len(), 3);
        assert_eq!(found[0].commits, 100);
        assert_eq!(found[1].commits, 7);
        assert_eq!(found[2].commits, 2);
        assert_eq!(p.groups.elsewhere(&a), 0);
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
