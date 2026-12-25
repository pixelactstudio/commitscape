use std::num::NonZeroU64;

use rayon::prelude::*;
use serde::Serialize;

const PIECE: usize = 1_024;

const ITEM_BELOW: u64 = 10_000_000;

/// Writes one value's JSON at the end of some bytes.
pub fn write(out: &mut Vec<u8>, value: &(impl Serialize + ?Sized)) -> serde_json::Result<()> {
    serde_json::to_writer(out, value)
}

/// Writes a comma and one value's JSON, as an item of a list written in pieces.
pub fn listed(out: &mut Vec<u8>, value: &(impl Serialize + ?Sized)) -> serde_json::Result<()> {
    out.push(b',');
    write(out, value)
}

/// Writes a comma and a path, or a part of one, as text.
pub fn text(out: &mut Vec<u8>, path: &[u8]) -> serde_json::Result<()> {
    let is_plain = |b: u8| (b' '..0x80).contains(&b) & (b != b'"') & (b != b'\\');
    if !path.iter().fold(true, |plain, &b| plain & is_plain(b)) {
        return listed(out, &String::from_utf8_lossy(path));
    }
    out.extend_from_slice(b",\"");
    out.extend_from_slice(path);
    out.push(b'"');
    Ok(())
}

/// A comma and a number of at most seven digits, ready to be written: its letters from the lowest byte on.
#[derive(Debug, Clone, Copy)]
pub struct Item(NonZeroU64);

impl Item {
    pub fn of(n: u64) -> Option<Item> {
        if n >= ITEM_BELOW {
            return None;
        }
        let (mut letters, mut rest) = (0, n);
        loop {
            letters = (letters | (u64::from(b'0') + rest % 10)) << 8;
            rest /= 10;
            if rest == 0 {
                break;
            }
        }
        NonZeroU64::new(letters | u64::from(b',')).map(Item)
    }

    pub fn write(self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.0.get().to_le_bytes());
        out.truncate(out.len() - self.0.leading_zeros() as usize / 8);
    }
}

/// Writes a comma and a number.
pub fn number(out: &mut Vec<u8>, n: impl Into<u64>) -> serde_json::Result<()> {
    let n = n.into();
    match Item::of(n) {
        Some(item) => item.write(out),
        None => listed(out, &n)?,
    }
    Ok(())
}

/// Lists written side by side, a piece of each at a time, as the pieces of each.
pub fn side_by_side<const N: usize>(pieces: Vec<[Vec<u8>; N]>) -> [Vec<Vec<u8>>; N] {
    let mut out = [const { Vec::new() }; N];
    for piece in pieces {
        for (list, own) in out.iter_mut().zip(piece) {
            list.push(own);
        }
    }
    out
}

/// An answer's JSON written field by field, its long lists on every thread of the pool.
#[derive(Default)]
pub struct Object {
    parts: Vec<Vec<u8>>,
}

impl Object {
    fn name(&mut self, name: &str) -> serde_json::Result<Vec<u8>> {
        let mut out = vec![if self.parts.is_empty() { b'{' } else { b',' }];
        write(&mut out, name)?;
        out.push(b':');
        Ok(out)
    }

    /// One field.
    pub fn put(&mut self, name: &str, value: &(impl Serialize + ?Sized)) -> serde_json::Result<()> {
        let mut out = self.name(name)?;
        write(&mut out, value)?;
        self.parts.push(out);
        Ok(())
    }

    /// A list of `len` items, each written from its place with a comma before it.
    pub fn list(
        &mut self,
        name: &str,
        len: usize,
        item: impl Fn(usize, &mut Vec<u8>) -> serde_json::Result<()> + Sync,
    ) -> serde_json::Result<()> {
        let pieces = (0..len.div_ceil(PIECE))
            .into_par_iter()
            .map(|n| {
                let mut out = Vec::with_capacity(PIECE * 8);
                for at in n * PIECE..((n + 1) * PIECE).min(len) {
                    item(at, &mut out)?;
                }
                Ok(out)
            })
            .collect::<serde_json::Result<Vec<Vec<u8>>>>()?;
        self.pieces(name, pieces)
    }

    /// A list already written in pieces, with a comma before every item.
    pub fn pieces(&mut self, name: &str, pieces: Vec<Vec<u8>>) -> serde_json::Result<()> {
        self.between(name, *b"[]", pieces)
    }

    /// An object already written in pieces, with a comma before every field.
    pub fn fields(&mut self, name: &str, pieces: Vec<Vec<u8>>) -> serde_json::Result<()> {
        self.between(name, *b"{}", pieces)
    }

    fn between(
        &mut self,
        name: &str,
        [open, close]: [u8; 2],
        pieces: Vec<Vec<u8>>,
    ) -> serde_json::Result<()> {
        let named = self.name(name)?;
        self.parts.push(named);
        let mut pieces = pieces.into_iter().filter(|p| !p.is_empty());
        let mut first = pieces.next().unwrap_or_else(|| vec![b',']);
        if let Some(comma) = first.first_mut() {
            *comma = open;
        }
        self.parts.push(first);
        self.parts.extend(pieces);
        self.parts.push(vec![close]);
        Ok(())
    }

    /// The whole object's JSON.
    pub fn done(mut self) -> Vec<u8> {
        if self.parts.is_empty() {
            return b"{}".to_vec();
        }
        self.parts.push(vec![b'}']);
        let mut out = vec![0; self.parts.iter().map(Vec::len).sum()];
        let mut rest = out.as_mut_slice();
        let mut places: Vec<(&mut [u8], &Vec<u8>)> = Vec::with_capacity(self.parts.len());
        for part in &self.parts {
            let (own, after) = rest.split_at_mut(part.len());
            places.push((own, part));
            rest = after;
        }
        places
            .into_par_iter()
            .for_each(|(own, part)| own.copy_from_slice(part));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn told(out: &[u8]) -> serde_json::Value {
        serde_json::from_slice(out).unwrap_or_default()
    }

    #[test]
    fn an_object_written_in_pieces_is_the_json_of_its_fields() -> serde_json::Result<()> {
        for len in [0, 1, PIECE - 1, PIECE, 3 * PIECE + 7] {
            let mut object = Object::default();
            object.put("first", "a \"b\"")?;
            object.list("numbers", len, |n, out| listed(out, &n))?;
            object.pieces(
                "odd",
                vec![Vec::new(), b",1,2".to_vec(), Vec::new(), b",3".to_vec()],
            )?;
            object.pieces("none", vec![Vec::new()])?;
            object.fields("held", vec![b",\"a\":1".to_vec(), b",\"b\":[]".to_vec()])?;
            object.fields("empty", Vec::new())?;
            object.put("last", &None::<u32>)?;
            let numbers: Vec<usize> = (0..len).collect();
            let expected = serde_json::json!({
                "first": "a \"b\"",
                "numbers": numbers,
                "odd": [1, 2, 3],
                "none": [],
                "held": {"a": 1, "b": []},
                "empty": {},
                "last": null,
            });
            assert_eq!(told(&object.done()), expected);
        }
        assert_eq!(Object::default().done(), b"{}");
        Ok(())
    }

    #[test]
    fn items_are_written_as_serde_writes_them() -> serde_json::Result<()> {
        let tens = (0..=19u32).map(|n| 10u64.pow(n));
        let numbers = tens.flat_map(|n| [n - 1, n, n + 1]).chain([u64::MAX]);
        for n in numbers.chain(0..2_000) {
            let (mut found, mut expected) = (b"[1".to_vec(), b"[1".to_vec());
            number(&mut found, n)?;
            listed(&mut expected, &n)?;
            assert_eq!(found, expected);
        }
        let letters = (0..=0x2_ffff).filter_map(char::from_u32).step_by(7);
        let mut names: Vec<Vec<u8>> = letters.map(|c| format!("a{c}/").into_bytes()).collect();
        names.extend((0..=255u8).map(|b| vec![b'a', b, b'b']));
        names.push(Vec::new());
        for name in names {
            let (mut found, mut expected) = (Vec::new(), Vec::new());
            text(&mut found, &name)?;
            listed(&mut expected, &String::from_utf8_lossy(&name))?;
            assert_eq!(found, expected);
        }
        Ok(())
    }

    #[test]
    fn lists_written_side_by_side_come_apart_in_order() {
        let piece = |n: u8| [vec![n], vec![n, n]];
        let [one, two] = side_by_side(vec![piece(1), piece(2)]);
        assert_eq!(one, [vec![1], vec![2]]);
        assert_eq!(two, [vec![1, 1], vec![2, 2]]);
    }
}
