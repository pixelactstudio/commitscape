use commitscape_core::{AuthorId, FileId, Oid, SignatureId};
use foldhash::{HashMap, HashMapExt};
use xxhash_rust::xxh3::Xxh3;

use super::{settings, Everyones, Survival, Survived};
use crate::cache::{leb128, read_leb128, repo_dir, CacheOptions, Loaded, Log};
use crate::ownership::Ownership;
use crate::threads::of_each;

const FILE: &str = "standing";
const MAGIC: &[u8; 8] = b"CSSTAND\x01";
const FOLDERS_TOGETHER: usize = 32;

/// What counting everyone at a head came to: how many files have owners, each person's Surviving Lines, and when lines were last written, each time with a file of the folder they are in and how many they are.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Standing {
    pub files: usize,
    pub people: Vec<Everyones>,
    pub written: Vec<(FileId, i64, u64)>,
}

/// Where the Standing of an Index's head is kept beside the Ownership, so that asking for it again counts nothing.
pub struct Standings {
    log: Option<Log>,
    key: u64,
}

impl Standings {
    /// The Standings kept in the cache for one Index, the people it tells apart and the settings of a count.
    pub fn of(
        loaded: &Loaded,
        ignored: &[Oid],
        max_changeset_size: u32,
        options: &CacheOptions,
    ) -> Standings {
        let index = &loaded.index;
        let mut key = Xxh3::new();
        key.update(&settings(max_changeset_size, ignored).to_le_bytes());
        key.update(&index.head_commit.map_or([0; 20], |head| head.0));
        key.update(&loaded.lineage.to_le_bytes());
        key.update(&(index.commits.len() as u64).to_le_bytes());
        for signature in (0..index.authors.signature_count() as u32).map(SignatureId) {
            let person = index.authors.person_of(signature);
            key.update(&person.map_or(u32::MAX, |p| p.0).to_le_bytes());
        }
        Standings {
            log: repo_dir(options, &index.repo).map(|dir| Log::at(dir.join(FILE), MAGIC)),
            key: key.digest(),
        }
    }

    /// The Standing kept, when it is that of this Index and these settings.
    pub fn read(&self) -> Option<Standing> {
        let blocks = self.log.as_ref()?.read();
        let (key, packed) = blocks.iter().next()?.split_first_chunk::<8>()?;
        (u64::from_le_bytes(*key) == self.key)
            .then(|| unpacked(packed))
            .flatten()
    }

    /// Keeps a Standing in place of the one there was.
    pub fn keep(&self, standing: &Standing) {
        let Some(log) = &self.log else {
            return;
        };
        let mut block = self.key.to_le_bytes().to_vec();
        pack(standing, &mut block);
        if let Err(e) = log.append(0, [block.as_slice()]) {
            tracing::warn!("the count of everyone's lines was not kept: {e}");
        }
    }
}

fn put_time(out: &mut Vec<u8>, time: i64) {
    leb128(out, ((time << 1) ^ (time >> 63)) as u64);
}

fn pack(standing: &Standing, out: &mut Vec<u8>) {
    leb128(out, standing.files as u64);
    let counted = standing.people.iter().filter_map(|p| match p.survived {
        Survived::Counted {
            lines,
            files,
            oldest,
        } => Some((p, lines, files, oldest)),
        Survived::OverBudget { .. } => None,
    });
    let counted: Vec<_> = counted.collect();
    leb128(out, counted.len() as u64);
    for (p, lines, files, oldest) in counted {
        leb128(out, u64::from(p.person.0));
        leb128(out, lines);
        leb128(out, u64::from(files));
        leb128(out, u64::from(oldest.is_some()));
        put_time(out, oldest.unwrap_or_default());
        leb128(out, p.years.len() as u64);
        for &(year, lines) in &p.years {
            put_time(out, year);
            leb128(out, lines);
        }
    }
    let folders = standing.written.chunk_by(|a, b| a.0 == b.0);
    for folder in folders {
        let file = folder.first().map_or(FileId(0), |w| w.0);
        leb128(out, folder.len() as u64);
        leb128(out, u64::from(file.0));
        let mut last = 0;
        for &(_, time, lines) in folder {
            put_time(out, time.wrapping_sub(last));
            leb128(out, lines);
            last = time;
        }
    }
}

struct Packed<'a>(&'a [u8]);

impl Packed<'_> {
    fn number(&mut self) -> Option<u64> {
        let (n, rest) = read_leb128(self.0)?;
        self.0 = rest;
        Some(n)
    }

    fn small(&mut self) -> Option<u32> {
        self.number()?.try_into().ok()
    }

    fn time(&mut self) -> Option<i64> {
        let n = self.number()?;
        Some((n >> 1) as i64 ^ -((n & 1) as i64))
    }
}

fn unpacked(packed: &[u8]) -> Option<Standing> {
    let mut rest = Packed(packed);
    let mut out = Standing {
        files: rest.number()?.try_into().ok()?,
        ..Standing::default()
    };
    for _ in 0..rest.number()? {
        let person = AuthorId(rest.small()?);
        let (lines, files) = (rest.number()?, rest.small()?);
        let (known, oldest) = (rest.number()? == 1, rest.time()?);
        let mut years = Vec::new();
        for _ in 0..rest.number()? {
            years.push((rest.time()?, rest.number()?));
        }
        out.people.push(Everyones {
            person,
            survived: Survived::Counted {
                lines,
                files,
                oldest: known.then_some(oldest),
            },
            years,
        });
    }
    out.written.reserve(rest.0.len() / 4);
    while !rest.0.is_empty() {
        let (count, file) = (rest.number()?, FileId(rest.small()?));
        let mut last = 0i64;
        for _ in 0..count {
            last = last.wrapping_add(rest.time()?);
            out.written.push((file, last, rest.number()?));
        }
    }
    Some(out)
}

impl Survival<'_> {
    /// Puts together what counting everyone from the head's whole Ownership came to. Lines of the files set `apart` are told apart from those of the others in their folder.
    pub fn standing(
        &self,
        ownership: &Ownership,
        people: Vec<Everyones>,
        apart: &[bool],
    ) -> Standing {
        Standing {
            files: ownership.len(),
            people,
            written: self.written(ownership, apart),
        }
    }

    fn written(&self, ownership: &Ownership, apart: &[bool]) -> Vec<(FileId, i64, u64)> {
        let span = tracing::info_span!("written");
        let _entered = span.enter();
        let times = self.each_commit(ownership, |c| Some(c.time));
        let mut folders: HashMap<(&[u8], bool), usize> = HashMap::new();
        let mut files: Vec<(FileId, Vec<&[u8]>)> = Vec::new();
        for (h, path) in self.head_files() {
            let folder = path.iter().rposition(|&b| b == b'/').unwrap_or(0);
            let folder = path.get(..folder).unwrap_or_default();
            let apart = apart.get(h.file.idx()) == Some(&true);
            let n = *folders.entry((folder, apart)).or_insert_with(|| {
                files.push((h.file, Vec::new()));
                files.len() - 1
            });
            if let Some((_, paths)) = files.get_mut(n) {
                paths.push(path);
            }
        }
        let parts = of_each(files.chunks(FOLDERS_TOGETHER).collect(), |folders| {
            let mut wrote = vec![0u64; times.len()];
            let mut wrote_some: Vec<u32> = Vec::new();
            let mut each: Vec<(i64, u64)> = Vec::new();
            let mut out: Vec<(FileId, i64, u64)> = Vec::new();
            for (file, paths) in folders {
                let owned = paths.iter().filter_map(|path| ownership.get(path));
                for owned in owned {
                    for (commit, lines) in owned.runs().filter(|run| run.1 > 0) {
                        let Some(wrote) = wrote.get_mut(commit as usize) else {
                            continue;
                        };
                        if *wrote == 0 {
                            wrote_some.push(commit);
                        }
                        *wrote += u64::from(lines);
                    }
                }
                each.clear();
                each.extend(wrote_some.drain(..).filter_map(|commit| {
                    let lines = std::mem::take(wrote.get_mut(commit as usize)?);
                    let time = (*times.get(commit as usize)?)?;
                    Some((time, lines))
                }));
                each.sort_unstable();
                for same in each.chunk_by(|a, b| a.0 == b.0) {
                    if let Some(&(time, _)) = same.first() {
                        out.push((*file, time, same.iter().map(|s| s.1).sum()));
                    }
                }
            }
            out
        });
        parts.into_iter().flatten().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_standing_is_read_as_it_was_packed() {
        let person = |n: u32, oldest: Option<i64>, years: &[(i64, u64)]| Everyones {
            person: AuthorId(n),
            survived: Survived::Counted {
                lines: years.iter().map(|y| y.1).sum(),
                files: n * 7,
                oldest,
            },
            years: years.to_vec(),
        };
        let standing = Standing {
            files: 1000,
            people: vec![
                person(0, None, &[]),
                person(700, Some(-5), &[(-1, 3), (1970, 300), (2024, 1)]),
                person(3, Some(1_700_000_000), &[(2023, 70_000)]),
            ],
            written: vec![
                (FileId(90), -86_400, 4),
                (FileId(90), 0, 1),
                (FileId(90), 1_700_000_000, 1 << 40),
                (FileId(2), 5, 6),
                (FileId(70_000), i64::MIN, 1),
                (FileId(70_000), i64::MAX, 2),
            ],
        };
        for standing in [standing, Standing::default()] {
            let mut packed = Vec::new();
            pack(&standing, &mut packed);
            assert_eq!(unpacked(&packed), Some(standing));
            packed.push(1);
            assert_eq!(unpacked(&packed), None);
        }
    }
}
