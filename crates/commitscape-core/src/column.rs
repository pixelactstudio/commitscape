use std::ops::{Deref, DerefMut};

use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Records laid out in memory a Column can stand on: a file mapped in place, read without decoding it.
pub trait Slab<T>: Send + Sync {
    fn get(&self) -> &[T];
    fn get_mut(&mut self) -> &mut [T];
}

/// One of the Index's long arrays: held in memory, or read in place from a mapped file.
pub struct Column<T: 'static> {
    owned: Vec<T>,
    mapped: Option<Mapped<T>>,
}

enum Mapped<T: 'static> {
    Held(Box<dyn Slab<T>>),
    ForGood(&'static [T]),
}

impl<T: 'static> Mapped<T> {
    fn get(&self) -> &[T] {
        match self {
            Mapped::Held(slab) => slab.get(),
            Mapped::ForGood(records) => records,
        }
    }
}

impl<T: 'static> Column<T> {
    /// A column read in place from a mapped file.
    pub fn mapped(slab: Box<dyn Slab<T>>) -> Self {
        Column {
            owned: Vec::new(),
            mapped: Some(Mapped::Held(slab)),
        }
    }

    pub fn is_mapped(&self) -> bool {
        self.mapped.is_some()
    }

    /// The same column, its mapping never given back, which makes looking a record up as quick as in a slice: for a program that opens a file once and ends when it has answered.
    pub fn for_good(self) -> Self {
        Column {
            owned: self.owned,
            mapped: self.mapped.map(|m| match m {
                Mapped::Held(slab) => {
                    let slab: &'static dyn Slab<T> = Box::leak(slab);
                    Mapped::ForGood(slab.get())
                }
                kept => kept,
            }),
        }
    }

    /// Whether looking a record up in the column goes through a mapping that can be given back, which a loop that does so for every commit is slower for.
    pub fn is_held(&self) -> bool {
        matches!(self.mapped, Some(Mapped::Held(_)))
    }

    /// The bytes the column holds on the heap: none when it is mapped.
    pub fn heap_bytes(&self) -> usize {
        self.owned.capacity() * std::mem::size_of::<T>()
    }
}

impl<T: Clone + 'static> Column<T> {
    /// The records as a vector, copied out of the mapping when the column is mapped.
    pub fn into_vec(self) -> Vec<T> {
        match self.mapped {
            Some(m) => m.get().to_vec(),
            None => self.owned,
        }
    }

    /// The records as a vector to grow or reorder, copied out of the mapping first when the column is mapped: on a long history that is the whole column on the heap, so a caller that may meet a mapped column says so first.
    pub fn vec_mut(&mut self) -> &mut Vec<T> {
        if let Some(m) = self.mapped.take() {
            self.owned = m.get().to_vec();
        }
        &mut self.owned
    }
}

impl<T: Clone + 'static> Column<T> {
    /// Adds a record at the end, as `Vec::push` does, copying a mapped column onto the heap first.
    pub fn push(&mut self, value: T) {
        self.vec_mut().push(value);
    }

    /// Keeps only the records `keep` says to, as `Vec::retain` does, copying a mapped column onto the heap first.
    pub fn retain(&mut self, keep: impl FnMut(&T) -> bool) {
        self.vec_mut().retain(keep);
    }

    /// Lengthens or shortens the column to `len` records, as `Vec::resize` does, copying a mapped column onto the heap first.
    pub fn resize(&mut self, len: usize, value: T) {
        self.vec_mut().resize(len, value);
    }

    /// Drops every record.
    pub fn clear(&mut self) {
        *self = Column::default();
    }
}

impl<T: Eq> Eq for Column<T> {}

impl<T> Deref for Column<T> {
    type Target = [T];

    fn deref(&self) -> &[T] {
        match &self.mapped {
            Some(m) => m.get(),
            None => &self.owned,
        }
    }
}

impl<T: Clone> DerefMut for Column<T> {
    fn deref_mut(&mut self) -> &mut [T] {
        if matches!(self.mapped, Some(Mapped::ForGood(_))) {
            self.vec_mut();
        }
        match &mut self.mapped {
            Some(Mapped::Held(slab)) => slab.get_mut(),
            _ => &mut self.owned,
        }
    }
}

impl<T> Default for Column<T> {
    fn default() -> Self {
        Column {
            owned: Vec::new(),
            mapped: None,
        }
    }
}

impl<T> From<Vec<T>> for Column<T> {
    fn from(owned: Vec<T>) -> Self {
        Column {
            owned,
            mapped: None,
        }
    }
}

impl<T: Clone> Clone for Column<T> {
    fn clone(&self) -> Self {
        Column::from(self.to_vec())
    }
}

impl<T: PartialEq> PartialEq for Column<T> {
    fn eq(&self, other: &Self) -> bool {
        **self == **other
    }
}

impl<T: std::fmt::Debug> std::fmt::Debug for Column<T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_list().entries(self.iter()).finish()
    }
}

impl<T: Serialize> Serialize for Column<T> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        (**self).serialize(s)
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Column<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Column::from(Vec::deserialize(d)?))
    }
}

impl<T> FromIterator<T> for Column<T> {
    fn from_iter<I: IntoIterator<Item = T>>(items: I) -> Self {
        Column::from(items.into_iter().collect::<Vec<T>>())
    }
}

impl<'a, T> IntoIterator for &'a Column<T> {
    type Item = &'a T;
    type IntoIter = std::slice::Iter<'a, T>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl<'a, T: Clone> IntoIterator for &'a mut Column<T> {
    type Item = &'a mut T;
    type IntoIter = std::slice::IterMut<'a, T>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter_mut()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Block(Vec<u32>);

    impl Slab<u32> for Block {
        fn get(&self) -> &[u32] {
            &self.0
        }

        fn get_mut(&mut self) -> &mut [u32] {
            &mut self.0
        }
    }

    #[test]
    fn a_column_mapped_for_good_reads_and_changes_as_every_other_does() {
        let held = || Column::mapped(Box::new(Block(vec![3, 1, 2])));
        let owned = || Column::from(vec![3u32, 1, 2]);
        for (make, is_held) in [
            (&held as &dyn Fn() -> Column<u32>, true),
            (&owned as &dyn Fn() -> Column<u32>, false),
        ] {
            assert_eq!(make().is_held(), is_held);
            for mut column in [make(), make().for_good()] {
                assert_eq!(&*column, &[3, 1, 2]);
                column.sort_unstable();
                assert_eq!(&*column, &[1, 2, 3]);
                column.push(4);
                assert_eq!(column.into_vec(), &[1, 2, 3, 4]);
            }
            assert!(!make().for_good().is_held());
            assert_eq!(make().for_good().into_vec(), &[3, 1, 2]);
            assert_eq!(make().for_good().is_mapped(), is_held);
        }
    }
}
