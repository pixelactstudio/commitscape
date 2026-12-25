use commitscape_core::Index;

use super::folders::Folders;
use super::postings::Postings;
use crate::spread::{sort_spread, spans, spread};
use crate::text::compare_text;

const PIECE: usize = 4_000;

/// The files at HEAD in the order of their paths as text, each by its row in `index.head`. `is_plain` says that every other way to order text gives the same: no path has a letter past U+FFFF or bytes that are no text.
#[derive(Debug, Default)]
pub struct Listing {
    pub rows: Vec<u32>,
    pub is_plain: bool,
}

fn is_text(path: &[u8]) -> bool {
    path.is_ascii() || std::str::from_utf8(path).is_ok()
}

fn is_plain(path: &[u8]) -> bool {
    path.iter().all(|&b| b < 0xf0)
}

fn first_letters(name: &[u8]) -> u64 {
    let mut out = [0; 8];
    for (slot, b) in out.iter_mut().zip(name) {
        *slot = *b;
    }
    u64::from_be_bytes(out)
}

impl Listing {
    pub(super) fn read(index: &Index, folders: &Folders) -> Listing {
        let files = index.head.len();
        let path = |row: u32| {
            let head = index.head.get(row as usize);
            head.and_then(|h| index.paths.path(h.file))
                .unwrap_or_default()
        };
        let every = |holds: fn(&[u8]) -> bool| {
            spread(spans(files, PIECE), |mut span| {
                span.all(|row| holds(path(row as u32)))
            })
            .into_iter()
            .all(|here| here)
        };
        if !every(is_text) {
            let mut rows: Vec<u32> = (0..files as u32).collect();
            sort_spread(&mut rows, PIECE, |&a, &b| compare_text(path(a), path(b)));
            return Listing {
                rows,
                is_plain: false,
            };
        }
        let is_plain = every(is_plain);
        let mut is_held = vec![false; folders.len()];
        for h in &index.head {
            for d in folders.up(folders.of(h.file)) {
                match is_held.get_mut(d as usize) {
                    Some(held) if !*held => *held = true,
                    _ => break,
                }
            }
        }
        let name = |entry: u32| match entry.checked_sub(files as u32) {
            Some(folder) => folders.name(index, folder),
            None => {
                let head = index.head.get(entry as usize);
                let end = head.map_or(0, |h| folders.end(folders.of(h.file)));
                path(entry).get(end..).unwrap_or_default()
            }
        };
        let around = |entry: usize| match entry.checked_sub(files) {
            Some(folder) if is_held.get(folder) == Some(&true) => folders.around(folder as u32),
            Some(_) => None,
            None => index.head.get(entry).map(|h| folders.of(h.file)),
        };
        let entries = files + folders.len();
        let letters: Vec<u64> = if is_plain {
                let read = |entry: usize| first_letters(name(entry as u32));
            spread(spans(entries, PIECE), |span| {
                span.map(read).collect::<Vec<u64>>()
            })
            .concat()
        } else {
            Vec::new()
        };
        let letters = |entry: u32| letters.get(entry as usize).copied().unwrap_or(0);
        let inside = Postings::gather(
            folders.len(),
            spans(entries, PIECE * 4),
            || (),
            |(), entry, given| given.extend(around(entry)),
        )
        .ordered(|&a, &b| {
            letters(a)
                .cmp(&letters(b))
                .then_with(|| compare_text(name(a), name(b)))
                .then(a.cmp(&b))
        });
        let mut rows = Vec::with_capacity(files);
        let mut open = vec![inside.of(0).iter()];
        while let Some(here) = open.last_mut() {
            match here.next() {
                Some(&entry) => match entry.checked_sub(files as u32) {
                    Some(folder) => open.push(inside.of(folder as usize).iter()),
                    None => rows.push(entry),
                },
                None => {
                    open.pop();
                }
            }
        }
        Listing { rows, is_plain }
    }

    pub fn heap_bytes(&self) -> usize {
        self.rows.capacity() * size_of::<u32>()
    }
}
