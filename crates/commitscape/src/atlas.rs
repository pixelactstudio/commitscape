use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::PathBuf;

use brotli::enc::backward_references::UnionHasher;
use brotli::enc::{
    compress_multi, BrotliEncoderMaxCompressedSizeMulti, BrotliEncoderParams, Owned, SendAlloc,
    StandardAlloc,
};
use brotli::SliceWrapper;
use clap::Args;
use commitscape_report::pack::{open_unpacked, read_pack, unpack, PackError};
use commitscape_report::universe::{atlas, write_rows};

#[derive(Args)]
pub struct AtlasArgs {
    /// The pack a Build wrote.
    pack: PathBuf,

    /// The folder to write the Atlas into, as `map.bin.br` and
    /// `names.bin.br`.
    #[arg(long, value_name = "DIR")]
    out: PathBuf,

    /// How hard brotli packs the Atlas, 1 to 11.
    #[arg(long, default_value_t = 5, value_parser = clap::value_parser!(u32).range(1..=11))]
    quality: u32,

    /// Also write the map and the names uncompressed (`map.bin`,
    /// `names.bin`) and the rows they are made from (`universe.jsonl`).
    #[arg(long, hide = true)]
    raw: bool,
}

const EACH_THREAD: usize = 1 << 18;

const MOST_PIECES: usize = 4;

struct Raw(Vec<u8>);

impl SliceWrapper<u8> for Raw {
    fn slice(&self) -> &[u8] {
        &self.0
    }
}

/// One brotli stream of `bytes`, cut into a piece for every thread there is work for, each of which still refers back to the bytes before it.
fn packed(bytes: Vec<u8>, quality: u32) -> anyhow::Result<Vec<u8>> {
    let params = BrotliEncoderParams {
        quality: quality as i32,
        lgwin: 24,
        size_hint: bytes.len(),
        ..Default::default()
    };
    let threads = (bytes.len() / EACH_THREAD + 1)
        .min(rayon::current_num_threads())
        .min(MOST_PIECES);
    let mut out = vec![0u8; BrotliEncoderMaxCompressedSizeMulti(bytes.len(), threads)];
    let mut each: Vec<_> = (0..threads)
        .map(|_| SendAlloc::new(StandardAlloc::default(), UnionHasher::Uninit))
        .collect();
    let len = compress_multi(&params, &mut Owned::new(Raw(bytes)), &mut out, &mut each)
        .map_err(|e| anyhow::anyhow!("brotli could not pack the Atlas: {e:?}"))?;
    out.truncate(len);
    Ok(out)
}

/// Makes the Universe's Atlas of a pack, reading the pack's columns in place, and writes its map and names packed with brotli as the Site sends them.
pub fn run(args: AtlasArgs) -> anyhow::Result<()> {
    std::fs::create_dir_all(&args.out)?;
    let unpacked = args.out.join("atlas.unpacked");
    let pack = match unpack(&args.pack, &unpacked) {
        Ok(_) => {
            let opened = open_unpacked(&unpacked);
            let _ = std::fs::remove_file(&unpacked);
            opened?
        }
        Err(PackError::Format(_)) => read_pack(&std::fs::read(&args.pack)?)?,
        Err(e) => return Err(e.into()),
    };
    let made = atlas(&pack)?;
    if args.raw {
        std::fs::write(args.out.join("map.bin"), &made.map)?;
        std::fs::write(args.out.join("names.bin"), &made.names)?;
        let mut rows = BufWriter::new(File::create(args.out.join("universe.jsonl"))?);
        write_rows(&pack, &mut rows)?;
        rows.flush()?;
    }
    let write = |name: &str, bytes| -> anyhow::Result<()> {
        std::fs::write(args.out.join(name), packed(bytes, args.quality)?)?;
        Ok(())
    };
    let (map, names) = rayon::join(
        || write("map.bin.br", made.map),
        || write("names.bin.br", made.names),
    );
    map.and(names)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used)]

    use super::*;
    use std::io::Read;

    #[test]
    fn what_is_packed_in_pieces_reads_back_as_one_stream() {
        for len in [0usize, 1, 70_000, EACH_THREAD, 5 * EACH_THREAD + 3] {
            let bytes: Vec<u8> = (0..len)
                .map(|i| ((i % 251) ^ (i / 977 % 7)) as u8)
                .collect();
            for quality in [1, 5] {
                let small = packed(bytes.clone(), quality).expect("packed");
                let mut read = Vec::new();
                brotli::Decompressor::new(small.as_slice(), 4096)
                    .read_to_end(&mut read)
                    .expect("one whole stream");
                assert!(read == bytes, "{len} bytes at quality {quality}");
            }
        }
    }
}
