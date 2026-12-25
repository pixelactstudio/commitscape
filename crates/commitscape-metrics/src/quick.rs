use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher, RandomState};
use std::sync::OnceLock;

const MIX: u64 = 0x9e37_79b9_7f4a_7c15;

/// A map whose keys are hashed in a few instructions, from a seed of this process so that no repository can choose keys that collide.
pub type QuickMap<K, V> = HashMap<K, V, Seeded>;

/// What goes with a few byte strings, to look up many others: one that is not among them is mostly told by its length and its last letters alone.
#[derive(Debug)]
pub struct Few<'k, V> {
    marks: [u64; 64],
    held: QuickMap<&'k [u8], V>,
}

impl<V> Default for Few<'_, V> {
    fn default() -> Self {
        Few {
            marks: [0; 64],
            held: QuickMap::default(),
        }
    }
}

fn mark(key: &[u8]) -> (usize, u64) {
    let last = key.last_chunk::<4>().copied().map_or(0, u32::from_le_bytes);
    let mixed = (last ^ key.len() as u32).wrapping_mul(MIX as u32 | 1);
    let bit = mixed >> 20;
    ((bit / 64) as usize, 1 << (bit % 64))
}

impl<'k, V: Default> Few<'k, V> {
    /// What goes with a key, made when there is nothing yet.
    pub fn entry(&mut self, key: &'k [u8]) -> &mut V {
        let (at, bit) = mark(key);
        if let Some(word) = self.marks.get_mut(at) {
            *word |= bit;
        }
        self.held.entry(key).or_default()
    }

    pub fn get(&self, key: &[u8]) -> Option<&V> {
        let (at, bit) = mark(key);
        let may_be = self.marks.get(at).is_some_and(|word| word & bit != 0);
        may_be.then(|| self.held.get(key)).flatten()
    }

    pub fn has(&self, key: &[u8]) -> bool {
        self.get(key).is_some()
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Seeded(u64);

impl Default for Seeded {
    fn default() -> Self {
        static SEED: OnceLock<u64> = OnceLock::new();
        Seeded(*SEED.get_or_init(|| RandomState::new().hash_one(MIX) | 1))
    }
}

impl BuildHasher for Seeded {
    type Hasher = Quick;

    fn build_hasher(&self) -> Quick {
        Quick {
            state: self.0,
            seed: self.0,
        }
    }
}

#[derive(Debug)]
pub struct Quick {
    state: u64,
    seed: u64,
}

fn folded(a: u64, b: u64) -> u64 {
    let wide = u128::from(a) * u128::from(b);
    (wide as u64) ^ ((wide >> 64) as u64)
}

impl Hasher for Quick {
    fn write(&mut self, bytes: &[u8]) {
        let (words, rest) = bytes.as_chunks::<8>();
        for word in words {
            self.write_u64(u64::from_le_bytes(*word));
        }
        let mut word = [0u8; 8];
        for (slot, b) in word.iter_mut().zip(rest) {
            *slot = *b;
        }
        self.write_u64(u64::from_le_bytes(word) ^ ((rest.len() as u64) << 56));
    }

    fn write_u8(&mut self, n: u8) {
        self.write_u64(u64::from(n));
    }

    fn write_u32(&mut self, n: u32) {
        self.write_u64(u64::from(n));
    }

    fn write_u64(&mut self, n: u64) {
        self.state = folded(self.state ^ n, MIX ^ self.seed);
    }

    fn write_usize(&mut self, n: usize) {
        self.write_u64(n as u64);
    }

    fn finish(&self) -> u64 {
        folded(self.state, self.seed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_of_any_length_are_told_apart() {
        let mut map: QuickMap<Vec<u8>, usize> = QuickMap::default();
        for n in 0..3_000usize {
            map.insert(n.to_string().into_bytes(), n);
            map.insert(vec![0; n], n);
        }
        for n in 0..3_000usize {
            assert_eq!(map.get(n.to_string().as_bytes()), Some(&n));
            assert_eq!(map.get(vec![0u8; n].as_slice()), Some(&n));
        }
        assert_eq!(map.len(), 6_000);
    }

    #[test]
    fn a_few_keys_are_found_and_nothing_else_is() {
        let keys: Vec<String> = (0..3_000).map(|n| format!("src/{n}.rs")).collect();
        let mut few: Few<'_, u32> = Few::default();
        for key in keys.iter().step_by(3) {
            *few.entry(key.as_bytes()) += 1;
        }
        *few.entry(b"") += 1;
        *few.entry(b"") += 1;
        *few.entry(b"abc") += 1;
        for (n, key) in keys.iter().enumerate() {
            assert_eq!(few.has(key.as_bytes()), n % 3 == 0, "{key}");
        }
        assert_eq!(few.get(b""), Some(&2));
        assert_eq!(
            (few.has(b"abc"), few.has(b"abd"), few.has(b"ab")),
            (true, false, false)
        );
    }

    #[test]
    fn hashes_spread_over_the_top_and_the_low_bits() {
        let hasher = Seeded::default();
        let mut low = std::collections::HashSet::new();
        let mut high = std::collections::HashSet::new();
        for n in 0..4_096u32 {
            let hash = hasher.hash_one(n);
            low.insert(hash & 0xfff);
            high.insert(hash >> 52);
        }
        assert!(low.len() > 2_000, "{}", low.len());
        assert!(high.len() > 2_000, "{}", high.len());
    }
}
