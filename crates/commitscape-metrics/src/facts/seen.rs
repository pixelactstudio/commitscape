/// Which of some numbered things were seen since it was last cleared, which takes no longer for many things than for few.
#[derive(Debug, Clone, Default)]
pub struct Seen {
    at: Vec<u32>,
    round: u32,
}

impl Seen {
    /// Nothing seen yet of `things` numbered things.
    pub fn new(things: usize) -> Seen {
        Seen {
            at: vec![0; things],
            round: 1,
        }
    }

    pub fn clear(&mut self) {
        match self.round.checked_add(1) {
            Some(next) => self.round = next,
            None => {
                self.at.fill(0);
                self.round = 1;
            }
        }
    }

    /// Marks one as seen; whether it was not yet.
    pub fn add(&mut self, thing: u32) -> bool {
        match self.at.get_mut(thing as usize) {
            Some(at) if *at != self.round => {
                *at = self.round;
                true
            }
            _ => false,
        }
    }

    pub fn has(&self, thing: u32) -> bool {
        self.at.get(thing as usize) == Some(&self.round)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_thing_is_new_once_until_it_is_cleared() {
        let mut seen = Seen::new(3);
        assert!(!seen.has(1));
        assert!(seen.add(1) && !seen.add(1) && seen.add(2));
        assert!(!seen.add(3), "a thing past the last one");
        seen.clear();
        assert!(!seen.has(1) && seen.add(1) && !seen.has(2));
        seen.round = u32::MAX;
        assert!(seen.add(0));
        seen.clear();
        assert!(!seen.has(0) && seen.add(0) && !seen.add(0));
    }
}
