use std::ops::Deref;
use std::sync::OnceLock;

use commitscape_core::Column;
use rayon::prelude::*;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

const NEVER: i64 = i64::MIN;

const AT_ONCE: usize = 1 << 16;

/// When each commit reached the default branch, kept as plain times so a file's can be read in place, and told as `Option`s, which are made the first time they are asked for.
#[derive(Default)]
pub struct Arrivals {
    times: Column<i64>,
    told: OnceLock<Vec<Option<i64>>>,
}

impl Arrivals {
    /// The times as they are kept, `i64::MIN` for a commit that never arrived.
    pub fn times(&self) -> &[i64] {
        &self.times
    }

    /// About how many bytes they hold in memory.
    pub fn heap_bytes(&self) -> usize {
        self.times.heap_bytes()
            + self
                .told
                .get()
                .map_or(0, |t| t.capacity() * std::mem::size_of::<Option<i64>>())
    }
}

impl From<Column<i64>> for Arrivals {
    fn from(times: Column<i64>) -> Self {
        Arrivals {
            times,
            told: OnceLock::new(),
        }
    }
}

impl From<Vec<Option<i64>>> for Arrivals {
    fn from(told: Vec<Option<i64>>) -> Self {
        Arrivals::from(
            told.into_iter()
                .map(|t| t.unwrap_or(NEVER))
                .collect::<Column<i64>>(),
        )
    }
}

impl Deref for Arrivals {
    type Target = [Option<i64>];

    fn deref(&self) -> &[Option<i64>] {
        self.told.get_or_init(|| {
            self.times
                .par_iter()
                .with_min_len(AT_ONCE)
                .map(|&t| (t != NEVER).then_some(t))
                .collect()
        })
    }
}

impl<'a> IntoIterator for &'a Arrivals {
    type Item = &'a Option<i64>;
    type IntoIter = std::slice::Iter<'a, Option<i64>>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl Clone for Arrivals {
    fn clone(&self) -> Self {
        Arrivals::from(self.times.clone())
    }
}

impl PartialEq for Arrivals {
    fn eq(&self, other: &Self) -> bool {
        self.times == other.times
    }
}

impl std::fmt::Debug for Arrivals {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_list().entries(self.iter()).finish()
    }
}

impl Serialize for Arrivals {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        (**self).serialize(s)
    }
}

impl<'de> Deserialize<'de> for Arrivals {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Arrivals::from(Vec::<Option<i64>>::deserialize(d)?))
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
        assert_eq!(&*arrivals, given.as_slice());
        assert_eq!(arrivals.clone(), arrivals);
        assert_eq!(arrivals.get(1), Some(&None));
        assert!(Arrivals::default().is_empty());
    }
}
