use commitscape_core::AuthorId;

use crate::people::Owner;

/// Commits counted by person for one folder or file after another: clearing it takes only as long as the counting did.
#[derive(Debug, Default)]
pub struct Tally {
    by: Vec<u32>,
    seen: Vec<u32>,
    total: u32,
}

impl Tally {
    /// An empty count for the people of an Index with `people` authors.
    pub fn new(people: usize) -> Tally {
        Tally {
            by: vec![0; people],
            ..Tally::default()
        }
    }

    pub fn add(&mut self, person: AuthorId) {
        if let Some(n) = self.by.get_mut(person.idx()) {
            if *n == 0 {
                self.seen.push(person.0);
            }
            *n += 1;
            self.total += 1;
        }
    }

    /// How many commits were counted.
    pub fn total(&self) -> u32 {
        self.total
    }

    pub fn is_empty(&self) -> bool {
        self.total == 0
    }

    /// How many people were counted.
    pub fn people(&self) -> usize {
        self.seen.len()
    }

    pub fn of(&self, person: AuthorId) -> u32 {
        self.by.get(person.idx()).copied().unwrap_or(0)
    }

    /// Everyone counted with their commits, in the order they were first counted.
    pub fn iter(&self) -> impl Iterator<Item = Owner> + '_ {
        self.seen.iter().map(|&id| Owner {
            author: AuthorId(id),
            commits: self.of(AuthorId(id)),
        })
    }

    /// The person with the most commits, the lowest number among equals.
    pub fn most(&self) -> Option<Owner> {
        self.iter()
            .min_by_key(|o| (std::cmp::Reverse(o.commits), o.author))
    }

    /// Everyone counted, the most commits first and then by number.
    pub fn owners(&self) -> Vec<Owner> {
        let mut out: Vec<Owner> = self.iter().collect();
        out.sort_unstable_by_key(|o| (std::cmp::Reverse(o.commits), o.author));
        out
    }

    pub fn clear(&mut self) {
        for id in self.seen.drain(..) {
            if let Some(n) = self.by.get_mut(id as usize) {
                *n = 0;
            }
        }
        self.total = 0;
    }
}
