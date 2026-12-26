use serde::{Deserialize, Deserializer, Serialize, Serializer};

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[repr(transparent)]
pub struct Oid(pub [u8; 20]);

impl Serialize for Oid {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_bytes(&self.0)
    }
}

impl<'de> Deserialize<'de> for Oid {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Oid, D::Error> {
        let bytes: serde_bytes::ByteArray<20> = serde_bytes::ByteArray::deserialize(d)?;
        Ok(Oid(bytes.into_array()))
    }
}

impl Oid {
    pub const ZERO: Oid = Oid([0; 20]);

    pub fn from_hex(s: &str) -> Option<Self> {
        let bytes = s.as_bytes();
        if bytes.len() != 40 {
            return None;
        }
        let mut out = [0u8; 20];
        for (i, slot) in out.iter_mut().enumerate() {
            let hi = hex_val(*bytes.get(i * 2)?)?;
            let lo = hex_val(*bytes.get(i * 2 + 1)?)?;
            *slot = (hi << 4) | lo;
        }
        Some(Oid(out))
    }

    pub fn from_bytes(b: &[u8]) -> Option<Self> {
        let arr: [u8; 20] = b.try_into().ok()?;
        Some(Oid(arr))
    }

    pub fn to_hex(self) -> String {
        String::from_utf8(self.hex().to_vec()).unwrap_or_default()
    }

    /// The letters of its hexadecimal form.
    pub fn hex(self) -> [u8; 40] {
        let mut out = [0; 40];
        for (two, b) in out.as_chunks_mut::<2>().0.iter_mut().zip(self.0) {
            *two = [nibble(b >> 4), nibble(b & 0xf)];
        }
        out
    }

    pub fn short(self) -> String {
        self.to_hex().chars().take(9).collect()
    }
}

fn hex_val(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn nibble(n: u8) -> u8 {
    match n {
        0..=9 => b'0' + n,
        _ => b'a' + n - 10,
    }
}

impl std::fmt::Debug for Oid {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Oid({})", self.to_hex())
    }
}

impl std::fmt::Display for Oid {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.to_hex())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KNOWN: &str = "adcc5f3bdc1a3c205141996ba01404b6e4b27310";

    #[test]
    fn hex_round_trips() {
        let oid = Oid::from_hex(KNOWN).expect("valid hex");
        assert_eq!(oid.to_hex(), KNOWN);
    }

    #[test]
    fn first_byte_is_parsed_big_endian() {
        let oid = Oid::from_hex(KNOWN).expect("valid hex");
        assert_eq!(oid.0[0], 0xad);
        assert_eq!(oid.0[19], 0x10);
    }

    #[test]
    fn short_form_is_nine_characters() {
        let oid = Oid::from_hex(KNOWN).expect("valid hex");
        assert_eq!(oid.short(), "adcc5f3bd");
    }

    #[test]
    fn round_trips_through_the_cache_encoding() {
        let oid = Oid::from_hex(KNOWN).expect("valid hex");
        let config = bincode::config::standard();
        let bytes = bincode::serde::encode_to_vec(oid, config).expect("encodes");
        assert_eq!(bytes.len(), 21, "a length byte and the twenty id bytes");
        let (back, _): (Oid, usize) =
            bincode::serde::decode_from_slice(&bytes, config).expect("decodes");
        assert_eq!(back, oid);
    }

    #[test]
    fn rejects_wrong_length_and_non_hex() {
        assert!(Oid::from_hex("abc").is_none());
        assert!(Oid::from_hex(&"z".repeat(40)).is_none());
        assert!(Oid::from_bytes(&[0u8; 32]).is_none());
    }
}
