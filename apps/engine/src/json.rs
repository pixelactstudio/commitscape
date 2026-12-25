use rayon::prelude::*;
use serde::Serialize;

const PIECE: usize = 4 * 1024;

/// Writes one value's JSON at the end of some bytes.
pub fn write(out: &mut Vec<u8>, value: &(impl Serialize + ?Sized)) -> serde_json::Result<()> {
    serde_json::to_writer(out, value)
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

    /// A list of `len` items, each written from its place.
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
                    out.push(b',');
                    item(at, &mut out)?;
                }
                Ok(out)
            })
            .collect::<serde_json::Result<Vec<Vec<u8>>>>()?;
        self.pieces(name, pieces)
    }

    /// A list already written in pieces, with a comma before every item.
    pub fn pieces(&mut self, name: &str, pieces: Vec<Vec<u8>>) -> serde_json::Result<()> {
        let named = self.name(name)?;
        self.parts.push(named);
        let mut pieces = pieces.into_iter().filter(|p| !p.is_empty());
        let mut first = pieces.next().unwrap_or_else(|| vec![b',']);
        if let Some(comma) = first.first_mut() {
            *comma = b'[';
        }
        self.parts.push(first);
        self.parts.extend(pieces);
        self.parts.push(vec![b']']);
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
            object.list("numbers", len, |n, out| write(out, &n))?;
            object.pieces(
                "odd",
                vec![Vec::new(), b",1,2".to_vec(), Vec::new(), b",3".to_vec()],
            )?;
            object.pieces("none", vec![Vec::new()])?;
            object.put("last", &None::<u32>)?;
            let numbers: Vec<usize> = (0..len).collect();
            let expected = serde_json::json!({
                "first": "a \"b\"",
                "numbers": numbers,
                "odd": [1, 2, 3],
                "none": [],
                "last": null,
            });
            assert_eq!(told(&object.done()), expected);
        }
        assert_eq!(Object::default().done(), b"{}");
        Ok(())
    }
}
