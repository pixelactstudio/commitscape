/// The place of no commit.
pub(super) const NOWHERE: u32 = u32::MAX;

/// The commits a commit reaches, itself included, each after its parents.
pub(super) fn reached<'p>(from: u32, count: usize, parents: &dyn Fn(u32) -> &'p [u32]) -> Vec<u32> {
    let mut seen = vec![false; count];
    let mut out = Vec::new();
    let mut stack: Vec<(u32, usize)> = Vec::new();
    let mut enter = |stack: &mut Vec<(u32, usize)>, commit: u32| {
        if let Some(seen) = seen.get_mut(commit as usize).filter(|s| !**s) {
            *seen = true;
            stack.push((commit, 0));
        }
    };
    enter(&mut stack, from);
    while let Some((commit, next)) = stack.last_mut() {
        match parents(*commit).get(*next).copied() {
            Some(parent) => {
                *next += 1;
                enter(&mut stack, parent);
            }
            None => {
                out.push(*commit);
                stack.pop();
            }
        }
    }
    out
}

/// The commits files are followed through, each after its parents, and those parents by their places among them, or `NOWHERE`.
#[derive(Debug, Default)]
pub(super) struct Course {
    pub commits: Vec<u32>,
    ends: Vec<u32>,
    parents: Vec<u32>,
    places: Vec<u32>,
}

impl Course {
    /// The commits one of `count` commits reaches, itself included. Those that `matters` says do not are left out: they hold what their first parent does.
    pub fn of<'p>(
        from: u32,
        count: usize,
        parents: &dyn Fn(u32) -> &'p [u32],
        matters: &dyn Fn(&[u32]) -> Option<Vec<bool>>,
    ) -> Course {
        let commits = reached(from, count, parents);
        let matter = matters(&commits);
        let mut out = Course {
            places: vec![NOWHERE; count],
            ..Course::default()
        };
        let matter = matter.as_deref().into_iter().flatten().copied();
        let matter = matter.chain(std::iter::repeat(true));
        for (&commit, matters) in commits.iter().zip(matter) {
            let place = if matters {
                for &parent in parents(commit) {
                    out.parents.push(out.place(parent));
                }
                out.ends.push(out.parents.len() as u32);
                out.commits.push(commit);
                out.commits.len() as u32 - 1
            } else {
                parents(commit).first().map_or(NOWHERE, |&p| out.place(p))
            };
            if let Some(slot) = out.places.get_mut(commit as usize) {
                *slot = place;
            }
        }
        out
    }

    /// Where the commit comes that holds what this one does.
    pub fn place(&self, commit: u32) -> u32 {
        self.places.get(commit as usize).copied().unwrap_or(NOWHERE)
    }

    /// The places of the parents of the `n`th commit.
    pub fn parents(&self, n: usize) -> &[u32] {
        let end = |n: usize| self.ends.get(n).map_or(0, |&end| end as usize);
        let from = n.checked_sub(1).map_or(0, end);
        self.parents.get(from..end(n)).unwrap_or_default()
    }
}
