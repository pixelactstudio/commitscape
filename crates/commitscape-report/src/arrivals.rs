use commitscape_core::Column;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

const NEVER: i64 = i64::MIN;

fn told(time: i64) -> Option<i64> {
    (time != NEVER).then_some(time)
}

/// When each commit reached the default branch, kept as plain times so a file's can be read in place.
#[derive(Default, Clone, PartialEq)]
pub struct Arrivals {
    times: Column<i64>,
}

impl Arrivals {
    /// When a commit arrived; None for one that never did, or that the history does not hold.
    pub fn at(&self, commit: usize) -> Option<i64> {
        self.times.get(commit).copied().and_then(told)
    }

    /// When each commit arrived, in the order of the history.
    pub fn iter(&self) -> impl Iterator<Item = Option<i64>> + '_ {
        self.times.iter().copied().map(told)
    }

    /// The times as they are kept, `i64::MIN` for a commit that never arrived.
    pub fn times(&self) -> &[i64] {
        &self.times
    }

    pub fn len(&self) -> usize {
        self.times.len()
    }

    pub fn is_empty(&self) -> bool {
        self.times.is_empty()
    }

    /// The bytes they hold on the heap.
    pub fn heap_bytes(&self) -> usize {
        self.times.heap_bytes()
    }
}

impl From<Column<i64>> for Arrivals {
    fn from(times: Column<i64>) -> Self {
        Arrivals { times }
    }
}

impl From<Vec<Option<i64>>> for Arrivals {
    fn from(told: Vec<Option<i64>>) -> Self {
        Arrivals {
            times: told.into_iter().map(|t| t.unwrap_or(NEVER)).collect(),
        }
    }
}

impl std::fmt::Debug for Arrivals {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_list().entries(self.iter()).finish()
    }
}

impl Serialize for Arrivals {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(self.iter())
    }
}

impl<'de> Deserialize<'de> for Arrivals {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Arrivals::from(Vec::<Option<i64>>::deserialize(d)?))
    }
}

/// When each commit reached the default branch, borrowed from a pack or Report, or from a plain list; empty when no Mainline is known.
#[derive(Debug, Clone, Copy)]
pub enum Arrived<'a> {
    Kept(&'a [i64]),
    Told(&'a [Option<i64>]),
}

impl Arrived<'_> {
    /// When a commit arrived; None for one that never did, or that the history does not hold.
    pub fn at(&self, commit: usize) -> Option<i64> {
        match self {
            Arrived::Kept(times) => times.get(commit).copied().and_then(told),
            Arrived::Told(times) => times.get(commit).copied().flatten(),
        }
    }

    pub fn is_empty(&self) -> bool {
        match self {
            Arrived::Kept(times) => times.is_empty(),
            Arrived::Told(times) => times.is_empty(),
        }
    }
}

impl Default for Arrived<'_> {
    fn default() -> Self {
        Arrived::Kept(&[])
    }
}

impl<'a> From<&'a Arrivals> for Arrived<'a> {
    fn from(arrivals: &'a Arrivals) -> Self {
        Arrived::Kept(arrivals.times())
    }
}

impl<'a> From<&'a Vec<Option<i64>>> for Arrived<'a> {
    fn from(told: &'a Vec<Option<i64>>) -> Self {
        Arrived::Told(told)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_are_told_as_they_were_given() {
        let given = vec![Some(3), None, Some(-1), Some(0)];
        let arrivals = Arrivals::from(given.clone());
        assert_eq!(arrivals.times(), &[3, NEVER, -1, 0]);
        assert_eq!(arrivals.iter().collect::<Vec<_>>(), given);
        assert_eq!(arrivals.clone(), arrivals);
        assert_eq!(format!("{arrivals:?}"), format!("{given:?}"));
        for lent in [Arrived::from(&arrivals), Arrived::from(&given)] {
            assert!(!lent.is_empty());
            for at in 0..5 {
                let there = given.get(at).copied().flatten();
                assert_eq!((lent.at(at), arrivals.at(at)), (there, there), "{at}");
            }
        }
        assert!(Arrivals::default().is_empty() && Arrived::default().is_empty());
    }
}
