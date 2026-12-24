use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher, RandomState};
use std::sync::OnceLock;

const MIX: u64 = 0x9e37_79b9_7f4a_7c15;

/// A map whose keys are hashed in a few instructions, from a seed of this process so that no repository can choose keys that collide.
pub type QuickMap<K, V> = HashMap<K, V, Seeded>;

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
        let mut chunks = bytes.chunks_exact(8);
        for chunk in &mut chunks {
            let mut word = [0u8; 8];
            word.copy_from_slice(chunk);
            self.write_u64(u64::from_le_bytes(word));
        }
        let rest = chunks.remainder();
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
