use flate2::{Compress, Compression, Decompress, FlushCompress, FlushDecompress, Status};

const LEVEL: u32 = 2;

const BLOCK: usize = 512;

const SAME: u8 = 0;

const PLAIN: u8 = 1;

const DEFLATED: u8 = 2;

const HEAD: usize = 5;

/// How a section's records are laid out: how many bytes each takes, which of its numbers (where they start and how many bytes they take, 4 or 8) are kept as their difference from the record before, and which bytes are not worth packing.
#[derive(Debug, Clone, Copy)]
pub(super) struct Shape {
    pub stride: usize,
    pub steps: &'static [(usize, usize)],
    pub plain: (usize, usize),
}

impl Shape {
    pub(super) const fn of(stride: usize) -> Shape {
        Shape {
            stride,
            steps: &[],
            plain: (0, 0),
        }
    }

    pub(super) const fn steps(stride: usize, steps: &'static [(usize, usize)]) -> Shape {
        Shape {
            stride,
            steps,
            plain: (0, 0),
        }
    }

    pub(super) const fn plain(self, from: usize, to: usize) -> Shape {
        Shape {
            plain: (from, to),
            ..self
        }
    }

    fn is_plain(&self, byte: usize) -> bool {
        let (from, to) = self.plain;
        (from..to).contains(&byte)
    }
}

fn number4(bytes: &[u8]) -> u32 {
    bytes.try_into().map_or(0, u32::from_ne_bytes)
}

fn number8(bytes: &[u8]) -> u64 {
    bytes.try_into().map_or(0, u64::from_ne_bytes)
}

fn step(records: &mut [u8], stride: usize, at: usize, width: usize) {
    if width == 8 {
        let mut before = 0u64;
        for r in records.chunks_exact_mut(stride) {
            if let Some(slot) = r.get_mut(at..at + 8) {
                let now = number8(slot);
                let d = now.wrapping_sub(before) as i64;
                slot.copy_from_slice(&(((d << 1) ^ (d >> 63)) as u64).to_le_bytes());
                before = now;
            }
        }
    } else {
        let mut before = 0u32;
        for r in records.chunks_exact_mut(stride) {
            if let Some(slot) = r.get_mut(at..at + 4) {
                let now = number4(slot);
                let d = now.wrapping_sub(before) as i32;
                slot.copy_from_slice(&(((d << 1) ^ (d >> 31)) as u32).to_le_bytes());
                before = now;
            }
        }
    }
}

fn unstep(records: &mut [u8], stride: usize, at: usize, width: usize) {
    if width == 8 {
        let mut before = 0u64;
        for r in records.chunks_exact_mut(stride) {
            if let Some(slot) = r.get_mut(at..at + 8) {
                let z = (&*slot).try_into().map_or(0, u64::from_le_bytes);
                before = before.wrapping_add((z >> 1) ^ (z & 1).wrapping_neg());
                slot.copy_from_slice(&before.to_ne_bytes());
            }
        }
    } else {
        let mut before = 0u32;
        for r in records.chunks_exact_mut(stride) {
            if let Some(slot) = r.get_mut(at..at + 4) {
                let z = (&*slot).try_into().map_or(0, u32::from_le_bytes);
                before = before.wrapping_add((z >> 1) ^ (z & 1).wrapping_neg());
                slot.copy_from_slice(&before.to_ne_bytes());
            }
        }
    }
}

fn split(records: &[u8], stride: usize, planes: &mut [u8]) {
    let n = records.len() / stride;
    for (b, block) in records.chunks(stride * BLOCK).enumerate() {
        for (byte, plane) in planes.chunks_exact_mut(n).enumerate() {
            let here = plane.get_mut(b * BLOCK..).unwrap_or_default();
            let from = block.get(byte..).unwrap_or(&[]);
            for (slot, value) in here.iter_mut().zip(from.iter().step_by(stride)) {
                *slot = *value;
            }
        }
    }
}

fn join(planes: &[u8], stride: usize, records: &mut [u8]) {
    let n = records.len() / stride;
    for (b, block) in records.chunks_mut(stride * BLOCK).enumerate() {
        for (byte, plane) in planes.chunks_exact(n).enumerate() {
            let here = plane.get(b * BLOCK..).unwrap_or(&[]);
            let to = block.get_mut(byte..).unwrap_or_default();
            for (slot, value) in to.iter_mut().step_by(stride).zip(here) {
                *slot = *value;
            }
        }
    }
}

/// Packs and unpacks records a chunk at a time, keeping its buffers between chunks. A chunk's numbers become differences where the shape says so, then each byte of a record goes with the same byte of every other: a byte that never changes takes one byte, one not worth packing is kept as it is, and the others are deflated.
pub(super) struct Planes {
    deflate: Compress,
    inflate: Decompress,
    turned: Vec<u8>,
}

impl Planes {
    pub(super) fn new() -> Planes {
        Planes {
            deflate: Compress::new(Compression::new(LEVEL), false),
            inflate: Decompress::new(false),
            turned: Vec::new(),
        }
    }

    /// Packs whole records onto the end of `out`, leaving `records` changed.
    pub(super) fn pack(
        &mut self,
        shape: &Shape,
        records: &mut [u8],
        out: &mut Vec<u8>,
    ) -> std::io::Result<()> {
        if records.is_empty() {
            return Ok(());
        }
        for &(at, width) in shape.steps {
            step(records, shape.stride, at, width);
        }
        let mut turned = std::mem::take(&mut self.turned);
        let planes: &[u8] = if shape.stride == 1 {
            records
        } else {
            turned.resize(records.len(), 0);
            split(records, shape.stride, &mut turned);
            &turned
        };
        let n = records.len() / shape.stride;
        for (byte, plane) in planes.chunks_exact(n).enumerate() {
            self.pack_plane(plane, shape.is_plain(byte), out)?;
        }
        self.turned = turned;
        Ok(())
    }

    fn pack_plane(&mut self, plane: &[u8], plain: bool, out: &mut Vec<u8>) -> std::io::Result<()> {
        let first = plane.first().copied().unwrap_or(0);
        if plane.get(1..) == plane.get(..plane.len().saturating_sub(1)) {
            out.extend_from_slice(&[SAME, first]);
            return Ok(());
        }
        let start = out.len();
        if !plain {
            out.extend_from_slice(&[DEFLATED, 0, 0, 0, 0]);
            out.reserve(plane.len());
            self.deflate.reset();
            let done = self
                .deflate
                .compress_vec(plane, out, FlushCompress::Finish)
                .map_err(std::io::Error::other)?;
            let packed = out.len() - start - HEAD;
            if done == Status::StreamEnd && packed < plane.len() {
                if let Some(slot) = out.get_mut(start + 1..start + HEAD) {
                    slot.copy_from_slice(&(packed as u32).to_le_bytes());
                }
                return Ok(());
            }
            out.truncate(start);
        }
        out.push(PLAIN);
        out.extend_from_slice(plane);
        Ok(())
    }

    /// Unpacks a chunk of `len` bytes of records, replacing what is in `records`. False when the bytes are not such a chunk.
    pub(super) fn unpack(
        &mut self,
        shape: &Shape,
        mut packed: &[u8],
        len: usize,
        records: &mut Vec<u8>,
    ) -> bool {
        records.clear();
        if len == 0 {
            return packed.is_empty();
        }
        if !len.is_multiple_of(shape.stride) {
            return false;
        }
        records.resize(len, 0);
        let mut turned = std::mem::take(&mut self.turned);
        let whole = {
            let planes: &mut [u8] = if shape.stride == 1 {
                records
            } else {
                turned.resize(len, 0);
                &mut turned
            };
            planes.chunks_exact_mut(len / shape.stride).all(|plane| {
                match self.unpack_plane(packed, plane) {
                    Some(rest) => {
                        packed = rest;
                        true
                    }
                    None => false,
                }
            })
        };
        if whole && shape.stride > 1 {
            join(&turned, shape.stride, records);
        }
        self.turned = turned;
        for &(at, width) in shape.steps {
            unstep(records, shape.stride, at, width);
        }
        whole && packed.is_empty()
    }

    fn unpack_plane<'p>(&mut self, packed: &'p [u8], plane: &mut [u8]) -> Option<&'p [u8]> {
        let (&how, rest) = packed.split_first()?;
        match how {
            SAME => {
                let (&value, rest) = rest.split_first()?;
                plane.fill(value);
                Some(rest)
            }
            PLAIN => {
                let (bytes, rest) = rest.split_at_checked(plane.len())?;
                plane.copy_from_slice(bytes);
                Some(rest)
            }
            DEFLATED => {
                let (size, rest) = rest.split_first_chunk::<4>()?;
                let (bytes, rest) =
                    rest.split_at_checked(usize::try_from(u32::from_le_bytes(*size)).ok()?)?;
                self.inflate.reset(false);
                let done = self
                    .inflate
                    .decompress(bytes, plane, FlushDecompress::Finish)
                    .ok()?;
                (done == Status::StreamEnd && self.inflate.total_out() == plane.len() as u64)
                    .then_some(rest)
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::indexing_slicing)]

    use super::*;

    fn noise(n: usize) -> Vec<u8> {
        let mut x = 0x9e37_79b9_7f4a_7c15u64;
        (0..n)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x as u8
            })
            .collect()
    }

    fn back(shape: Shape, records: &[u8]) -> usize {
        let mut planes = Planes::new();
        let mut packed = Vec::new();
        planes
            .pack(&shape, &mut records.to_vec(), &mut packed)
            .expect("packed");
        let mut out = vec![9; 3];
        assert!(planes.unpack(&shape, &packed, records.len(), &mut out));
        assert_eq!(out, records);
        if !packed.is_empty() {
            assert!(!planes.unpack(&shape, &packed[..packed.len() - 1], records.len(), &mut out));
        }
        packed.push(0);
        assert!(!planes.unpack(&shape, &packed, records.len(), &mut out));
        packed.len() - 1
    }

    #[test]
    fn records_come_back_whatever_their_shape_and_however_many() {
        const MIXED: Shape = Shape::steps(24, &[(0, 8), (8, 4)]).plain(12, 20);
        for n in [0, 1, 2, BLOCK - 1, BLOCK, BLOCK + 1, 3 * BLOCK + 7] {
            for shape in [
                Shape::of(1),
                Shape::of(5),
                Shape::steps(4, &[(0, 4)]),
                Shape::steps(8, &[(0, 8)]),
                Shape::steps(8, &[(0, 4), (4, 4)]),
                MIXED,
            ] {
                back(shape, &noise(n * shape.stride));
                back(shape, &vec![7; n * shape.stride]);
            }
        }
    }

    #[test]
    fn numbers_that_grow_by_little_pack_into_almost_nothing() {
        let grown: Vec<u8> = (0..60_000u32)
            .flat_map(|i| (i * 3 + 1_000_000).to_ne_bytes())
            .collect();
        assert!(back(Shape::steps(4, &[(0, 4)]), &grown) < 1000);
        let falling: Vec<u8> = (0..60_000i64)
            .flat_map(|i| (i64::MIN + 5).wrapping_sub(i * 7).to_ne_bytes())
            .collect();
        assert!(back(Shape::steps(8, &[(0, 8)]), &falling) < 2000);
        assert!(back(Shape::of(1), &noise(100_000)) <= 100_001);
    }

    #[test]
    fn bytes_that_are_no_chunk_are_refused() {
        let mut planes = Planes::new();
        let mut out = Vec::new();
        let shape = Shape::of(2);
        for bad in [
            &[][..],
            &[3, 0],
            &[SAME],
            &[PLAIN, 1, 2],
            &[DEFLATED, 9, 0, 0, 0, 1],
            &[DEFLATED, 2, 0, 0, 0, 0xff, 0xff, SAME, 0],
        ] {
            assert!(!planes.unpack(&shape, bad, 8, &mut out), "{bad:?}");
        }
        assert!(!planes.unpack(&shape, &[SAME, 1, SAME, 2], 7, &mut out));
        assert!(planes.unpack(&shape, &[SAME, 1, SAME, 2], 8, &mut out));
        assert_eq!(out, [1, 2, 1, 2, 1, 2, 1, 2]);
    }
}
