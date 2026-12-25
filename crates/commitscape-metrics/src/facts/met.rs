/// How many times each of some numbered things was met, and which were, in the order they first were: forgetting them takes only as long as the meeting did.
#[derive(Debug, Default)]
pub struct Met {
    times: Vec<u32>,
    met: Vec<u32>,
    many: usize,
}

impl Met {
    /// Nothing met yet of `things` numbered things.
    pub fn new(things: usize) -> Met {
        Met {
            times: vec![0; things],
            met: vec![0; things + 1],
            many: 0,
        }
    }

    /// Meets each of some things once more.
    pub fn meet(&mut self, things: &[u32]) {
        let (times, met) = (self.times.as_mut_slice(), self.met.as_mut_slice());
        let mut many = self.many;
        for &thing in things {
            let slots = (times.get_mut(thing as usize), met.get_mut(many));
            if let (Some(times), Some(next)) = slots {
                *next = thing;
                many += usize::from(*times == 0);
                *times += 1;
            }
        }
        self.many = many;
    }

    /// How many different things were met.
    pub fn len(&self) -> usize {
        self.many
    }

    pub fn is_empty(&self) -> bool {
        self.many == 0
    }

    pub fn has(&self, thing: u32) -> bool {
        self.times.get(thing as usize).is_some_and(|&n| n != 0)
    }

    /// Tells everything that was met and how many times, in the order it first was, and forgets it.
    pub fn drain(&mut self, mut each: impl FnMut(u32, u32)) {
        for &thing in self.met.get(..self.many).unwrap_or_default() {
            if let Some(times) = self.times.get_mut(thing as usize) {
                each(thing, std::mem::take(times));
            }
        }
        self.many = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn things_are_told_once_in_the_order_they_were_first_met() {
        let mut met = Met::new(4);
        for _ in 0..2 {
            assert!(met.is_empty() && !met.has(3));
            met.meet(&[3, 1, 3, 9]);
            met.meet(&[]);
            met.meet(&[0, 1, 2, 3]);
            assert_eq!(met.len(), 4);
            assert!(met.has(3) && !met.has(9));
            let mut told = Vec::new();
            met.drain(|thing, times| told.push((thing, times)));
            assert_eq!(told, [(3, 3), (1, 2), (0, 1), (2, 1)]);
        }
    }
}
