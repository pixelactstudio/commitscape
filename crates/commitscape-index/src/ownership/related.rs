use commitscape_core::{Index, PathId};
use foldhash::HashSet;

use crate::cache::RenameStore;
use crate::hunks::Tag;
use crate::source::RawChangeKind;
use crate::threads::{of_each, threads};
use crate::trail::{Step, Steps};

const MOST_PARTS: usize = 64;

struct Contents {
    tags: HashSet<Tag>,
    bits: Vec<u64>,
}

impl Contents {
    fn bit(tag: Tag) -> (usize, u64) {
        let [a, b, c, ..] = tag.start();
        (usize::from(a) << 8 | usize::from(b), 1 << (c & 63))
    }

    fn add(&mut self, tag: Tag) {
        let (word, bit) = Contents::bit(tag);
        if let Some(word) = self.bits.get_mut(word) {
            *word |= bit;
        }
        self.tags.insert(tag);
    }

    fn has(&self, tag: Tag) -> bool {
        let (word, bit) = Contents::bit(tag);
        self.bits.get(word).is_some_and(|word| word & bit != 0) && self.tags.contains(&tag)
    }
}

#[derive(Default)]
struct Round {
    paths: Vec<PathId>,
    tags: Vec<Tag>,
}

fn is(kind: RawChangeKind) -> impl Fn(&&Step) -> bool {
    move |s| s.kind() == kind
}

/// Which paths there are to follow to say where the files at some paths came from: those, the ones a commit deleted that others were made from, and every one that ever held what one of them did, as a merge may have had it from there. None when they are most of the repository, so that following all is as well.
pub(super) fn related(
    index: &Index,
    steps: &Steps,
    renames: &RenameStore,
    asked: &[PathId],
) -> Option<Vec<bool>> {
    let mut inside = vec![false; index.paths.path_names().count()];
    let most = inside.len() / 2;
    let mut count = 0;
    let mut contents = Contents {
        tags: HashSet::default(),
        bits: vec![0; 1 << 16],
    };
    let mut more: Vec<PathId> = asked.to_vec();
    let commits = index.commits.len();
    let share = commits.div_ceil(4 * threads(MOST_PARTS)).max(1);
    let shares = || (0..commits).step_by(share);
    loop {
        let before = count;
        for path in more.drain(..) {
            if let Some(slot) = inside.get_mut(path.idx()).filter(|s| !**s) {
                *slot = true;
                count += 1;
            }
        }
        if count == before {
            return Some(inside);
        }
        if count > most.max(asked.len()) {
            return None;
        }
        let within = |s: &Step| inside.get(s.path.idx()) == Some(&true);
        let rounds = of_each(shares().collect(), |from| {
            let mut round = Round::default();
            for c in from..(from + share).min(commits) {
                let steps = steps.of(c).unwrap_or_default();
                if steps.iter().any(within) {
                    let commit = index.commits.get(c);
                    let came = commit.filter(|c| !c.is_merge()).map(|c| renames.of(&c.id));
                    look(
                        steps,
                        came.map(Option::unwrap_or_default),
                        &within,
                        &mut round,
                    );
                }
            }
            round
        });
        for round in rounds {
            more.extend(round.paths);
            for tag in round.tags {
                contents.add(tag);
            }
        }
        let alike = of_each(steps.parts().collect(), |steps| {
            let alike = |s: &&Step| !within(s) && !s.after().is_none() && contents.has(s.after());
            steps
                .iter()
                .filter(alike)
                .map(|s| s.path)
                .collect::<Vec<_>>()
        });
        more.extend(alike.into_iter().flatten());
    }
}

fn look(
    steps: &[Step],
    came: Option<&[(u32, u32)]>,
    within: &dyn Fn(&Step) -> bool,
    round: &mut Round,
) {
    let followed = steps.iter().zip(0u32..).filter(|(s, _)| within(s));
    let followed = followed.filter(|(s, _)| s.kind() != RawChangeKind::Deleted);
    let mut deleted: Option<Vec<(Tag, PathId)>> = None;
    for (step, n) in followed {
        round.tags.push(step.after());
        let Some(came) = came.filter(|_| step.kind() == RawChangeKind::Added) else {
            continue;
        };
        let deleted = deleted.get_or_insert_with(|| {
            let deleted = steps.iter().filter(is(RawChangeKind::Deleted));
            let mut deleted: Vec<_> = deleted.map(|s| (s.before(), s.path)).collect();
            deleted.sort_unstable();
            deleted
        });
        let from = deleted.partition_point(|d| d.0 < step.after());
        let same = deleted.iter().skip(from);
        let same = same.take_while(|d| d.0 == step.after());
        round.paths.extend(same.map(|d| d.1));
        if let Ok(i) = came.binary_search_by_key(&n, |c| c.0) {
            let place = came.get(i).map_or(0, |c| c.1 as usize);
            let from = steps.iter().filter(is(RawChangeKind::Deleted)).nth(place);
            round.paths.extend(from.map(|s| s.path));
        }
    }
}
