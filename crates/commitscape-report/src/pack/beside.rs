use std::path::Path;

use commitscape_core::{Column, Record};
use commitscape_map::{Laid, Laying};
use serde::de::DeserializeOwned;
use serde::Serialize;

use super::tables::{self, Columns, Section, EMAILS, LONG, SECTIONS};
use super::{config, decoded, lengths_of, Pack, PackError, FORMAT};

const REPORT: [u8; 8] = *b"CSREPRT1";

const PEOPLE: [u8; 8] = *b"CSPEOPL1";

const NOTE: usize = SECTIONS;

fn laid(
    to: &Path,
    magic: [u8; 8],
    id: u64,
    lengths: &[u64],
    write: impl FnOnce(&Laying) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let laying = Laying::start(to, magic, id, lengths)?;
    write(&laying)?;
    laying.sync()?;
    laying.finish()?;
    Ok(())
}

/// Keeps a pack for later runs on this machine as two files in `dir`, laid out to be read in place: its email addresses in `people`, everything else but its commits, changes and subjects, which the cache's own columns hold, in `report`. Only their owner may read them, each is on the disk before it has its name, and `id` names the state of the repository they were made from. `note` is given back with the pack.
pub fn keep(pack: &Pack, note: &impl Serialize, dir: &Path, id: u64) -> Result<(), PackError> {
    std::fs::create_dir_all(dir)?;
    let rest = tables::rest_of(pack, FORMAT)?;
    let note = bincode::serde::encode_to_vec(note, config())
        .map_err(|e| PackError::Encode(e.to_string()))?;
    let rows = tables::rows_of(pack, &rest);
    let mut lengths = lengths_of(&rows);
    let emails = EMAILS.map(|s| lengths.get(s).copied().unwrap_or(0));
    laid(&dir.join("people"), PEOPLE, id, &emails, |laying| {
        for (at, &section) in EMAILS.iter().enumerate() {
            if let Some(row) = rows.get(section) {
                row.lay(laying, at)?;
            }
        }
        Ok(())
    })?;
    let apart = |section: usize| LONG.contains(&section) || EMAILS.contains(&section);
    for (section, len) in lengths.iter_mut().enumerate() {
        if apart(section) {
            *len = 0;
        }
    }
    lengths.push(note.len() as u64);
    laid(&dir.join("report"), REPORT, id, &lengths, |laying| {
        for (section, row) in rows.iter().enumerate() {
            if !apart(section) {
                row.lay(laying, section)?;
            }
        }
        laying.write_at(NOTE, 0, &note)
    })?;
    Ok(())
}

struct Beside {
    report: Laid,
    people: Laid,
}

impl Columns for Beside {
    fn column<T: Record>(&self, section: Section) -> Result<Column<T>, PackError> {
        let section = section as usize;
        match EMAILS.iter().position(|&s| s == section) {
            Some(at) => self.people.column(at),
            None => self.report.column(section),
        }
        .map(Column::for_good)
        .map_err(|e| PackError::Decode(e.to_string()))
    }
}

/// The pack `keep` kept in `dir` and its note, its columns read in place until the program ends and its commits, changes and subjects empty. None when nothing was kept for `id`, or when anything wrote to the files since.
pub fn kept<N: DeserializeOwned>(dir: &Path, id: u64) -> Option<(Pack, N)> {
    let open = |name: &str, magic| {
        Laid::open(&dir.join(name), magic)
            .ok()
            .filter(|laid| laid.sealed() && laid.id == id)
    };
    let from = Beside {
        report: open("report", REPORT)?,
        people: open("people", PEOPLE)?,
    };
    let rest = from.report.bytes(Section::Rest as usize).ok()?;
    let note = decoded(&from.report.bytes(NOTE).ok()?).ok()?;
    Some((tables::pack_of(&rest, &from).ok()?, note))
}
