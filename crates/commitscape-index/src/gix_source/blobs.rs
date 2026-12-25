use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use commitscape_core::Oid;
use gix::objs::FindExt;

use super::objects::{At, Kind, Objects};
use super::{with_delta_cache, GixError, GixRepo};
use crate::source::BlobSink;
use crate::threads::{of_each, on_each, threads};

const BATCH: usize = 32;

const FINDS: usize = 4096;

const THREAD_BYTES: usize = 8 * 1024 * 1024;

const MANY: usize = 64;

/// Hands the blobs over as they lie in the packs, on several threads unless the source is one thread's own.
pub(super) fn read(source: &GixRepo, blobs: &[Oid], sink: BlobSink<'_>) -> Result<(), GixError> {
    let packs = source.packs();
    if blobs.len() * MANY > packs.objects() {
        packs.ready_for_many();
    }
    let order = in_pack_order(source, blobs);
    let next = AtomicUsize::new(0);
    let failed = AtomicBool::new(false);
    let first_error: Mutex<Option<GixError>> = Mutex::new(None);
    let sync = &source.sync;

    let work = if source.is_local { 1 } else { order.len() };
    on_each(threads(work.div_ceil(BATCH)), |_| {
        let mut objects = Objects::new(packs, THREAD_BYTES);
        let mut others = None;
        let mut buf = Vec::new();
        while !failed.load(Ordering::Relaxed) {
            let start = next.fetch_add(BATCH, Ordering::Relaxed);
            let Some(batch) = order.get(start..(start + BATCH).min(order.len())) else {
                return;
            };
            if batch.is_empty() {
                return;
            }
            for &(at, place) in batch {
                let packed = match at {
                    Some(at) => objects.read(at),
                    None => None,
                };
                if let Some((Kind::Blob, bytes)) = packed {
                    sink(place, bytes);
                    continue;
                }
                let Some(id) = blobs.get(place).and_then(|id| GixRepo::to_gix(*id)) else {
                    continue;
                };
                let repo = others.get_or_insert_with(|| {
                    let mut repo = sync.to_thread_local();
                    with_delta_cache(&mut repo);
                    repo
                });
                match repo.objects.find_blob(&id, &mut buf) {
                    Ok(blob) => sink(place, blob.data),
                    Err(e) => {
                        failed.store(true, Ordering::Relaxed);
                        if let Ok(mut slot) = first_error.lock() {
                            slot.get_or_insert(GixError::Git {
                                context: "reading a file at HEAD",
                                source: Box::new(e),
                            });
                        }
                        return;
                    }
                }
            }
        }
    });

    match first_error.into_inner().ok().flatten() {
        Some(e) => Err(e),
        None => Ok(()),
    }
}

pub(super) fn in_pack_order(source: &GixRepo, blobs: &[Oid]) -> Vec<(Option<At>, usize)> {
    let packs = source.packs();
    let part = if source.is_local { blobs.len() } else { FINDS };
    let parts: Vec<(usize, &[Oid])> = (0..)
        .step_by(part.max(1))
        .zip(blobs.chunks(part.max(1)))
        .collect();
    let mut order: Vec<(Option<At>, usize)> = of_each(parts, |(first, ids)| {
        let mut found = Vec::with_capacity(ids.len());
        packs.find_all(ids, &mut found);
        found.into_iter().zip(first..).collect::<Vec<_>>()
    })
    .into_iter()
    .flatten()
    .collect();
    order.sort_unstable();
    order
}
