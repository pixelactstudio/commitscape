use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use commitscape_core::Oid;
use gix::objs::FindExt;

use super::objects::{At, Kind, Objects, Packs};
use super::{with_delta_cache, GixError, GixRepo};
use crate::source::BlobSink;
use crate::threads::{of_each, on_each, threads};

const BATCH: usize = 256;

const FINDS: usize = 4096;

const THREAD_BYTES: usize = 8 * 1024 * 1024;

const MANY: usize = 64;

pub(super) fn read(source: &GixRepo, blobs: &[Oid], sink: BlobSink<'_>) -> Result<(), GixError> {
    let packs = source.packs();
    if blobs.len() * MANY > packs.objects() {
        packs.ready_for_many();
    }
    let order = in_pack_order(packs, blobs);
    let next = AtomicUsize::new(0);
    let failed = AtomicBool::new(false);
    let first_error: Mutex<Option<GixError>> = Mutex::new(None);
    let sync = &source.sync;

    on_each(threads(order.len().div_ceil(BATCH)), |_| {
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

pub(super) fn in_pack_order(packs: &Packs, blobs: &[Oid]) -> Vec<(Option<At>, usize)> {
    let parts: Vec<(usize, &[Oid])> = blobs
        .chunks(FINDS)
        .enumerate()
        .map(|(n, ids)| (n * FINDS, ids))
        .collect();
    let mut order: Vec<(Option<At>, usize)> = of_each(parts, |(first, ids)| {
        (first..)
            .zip(ids)
            .map(|(place, id)| (packs.find(id), place))
            .collect::<Vec<_>>()
    })
    .into_iter()
    .flatten()
    .collect();
    order.sort_unstable();
    order
}
