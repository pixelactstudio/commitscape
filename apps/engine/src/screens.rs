use std::collections::HashMap;
use std::fs::File;
use std::io;
use std::path::Path;

use serde_json::value::RawValue;

use crate::params;

const MAGIC: &[u8; 8] = b"CSANSW01";

/// The answers a Build stored beside a pack, by the question they answer: read from their file one at a time when asked for.
#[derive(Default)]
pub struct Stored {
    file: Option<File>,
    placed: HashMap<String, (u64, u32)>,
}

fn broken(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why.to_string())
}

fn number(bytes: &[u8]) -> io::Result<(u32, &[u8])> {
    let (n, rest) = bytes
        .split_first_chunk::<4>()
        .ok_or_else(|| broken("cut short"))?;
    Ok((u32::from_le_bytes(*n), rest))
}

/// Each question's path and its parameters as the engine keeps answers under them, from the key the Site asks it by.
fn question(key: &str) -> String {
    let (path, query) = key.split_once('?').unwrap_or((key, ""));
    params::key(path, &params::asked(&params::from_query(query)))
}

fn laid_out(gzipped: &[u8]) -> io::Result<Vec<u8>> {
    let mut text = Vec::new();
    io::Read::read_to_end(&mut flate2::read::GzDecoder::new(gzipped), &mut text)?;
    let answers: HashMap<String, &RawValue> = serde_json::from_slice(&text)?;
    let mut table = Vec::new();
    let mut at = 0u64;
    for (key, answer) in &answers {
        let key = question(key);
        let len = u32::try_from(answer.get().len()).map_err(io::Error::other)?;
        table.extend_from_slice(&(key.len() as u32).to_le_bytes());
        table.extend_from_slice(key.as_bytes());
        table.extend_from_slice(&len.to_le_bytes());
        at += u64::from(len);
    }
    let mut out = Vec::with_capacity(MAGIC.len() + 12 + table.len() + at as usize);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&(table.len() as u32).to_le_bytes());
    out.extend_from_slice(&at.to_le_bytes());
    out.extend_from_slice(&table);
    for answer in answers.values() {
        out.extend_from_slice(answer.get().as_bytes());
    }
    Ok(out)
}

impl Stored {
    /// Keeps the answers of a gzipped JSON object, as a Build writes it, in a file of their own, where each is found without reading the others.
    pub fn keep(gzipped: &[u8], to: &Path) -> io::Result<Stored> {
        let part = to.with_extension("answers.part");
        std::fs::write(&part, laid_out(gzipped)?)?;
        std::fs::rename(&part, to)?;
        Stored::open(to)
    }

    /// Opens a file `keep` wrote.
    pub fn open(path: &Path) -> io::Result<Stored> {
        let file = File::open(path)?;
        let size = file.metadata()?.len();
        let mut head = [0u8; 20];
        commitscape_map::read_exact_at(&file, &mut head, 0)?;
        let rest = head
            .strip_prefix(MAGIC)
            .ok_or_else(|| broken("not stored answers"))?;
        let (len, rest) = number(rest)?;
        let answers = rest
            .try_into()
            .map(u64::from_le_bytes)
            .map_err(|_| broken("cut short"))?;
        let first = head.len() as u64 + u64::from(len);
        if first.checked_add(answers) != Some(size) {
            return Err(broken("cut short"));
        }
        let mut table = vec![0u8; len as usize];
        commitscape_map::read_exact_at(&file, &mut table, head.len() as u64)?;
        let mut rest = table.as_slice();
        let mut at = first;
        let mut placed = HashMap::new();
        while !rest.is_empty() {
            let (n, after) = number(rest)?;
            let (key, after) = after
                .split_at_checked(n as usize)
                .ok_or_else(|| broken("cut short"))?;
            let (len, after) = number(after)?;
            placed.insert(String::from_utf8_lossy(key).into_owned(), (at, len));
            at += u64::from(len);
            rest = after;
        }
        Ok(Stored {
            file: Some(file),
            placed,
        })
    }

    /// Whether an answer is stored for a question.
    pub fn holds(&self, question: &str) -> bool {
        self.placed.contains_key(question)
    }

    /// The answer stored for a question, when there is one.
    pub fn get(&self, question: &str) -> Option<Vec<u8>> {
        let &(at, len) = self.placed.get(question)?;
        let mut out = vec![0u8; len as usize];
        commitscape_map::read_exact_at(self.file.as_ref()?, &mut out, at).ok()?;
        Some(out)
    }

    /// About how many bytes the table of answers holds in memory; the answers themselves stay in the file.
    pub fn heap_bytes(&self) -> u64 {
        self.placed.keys().map(|k| k.len() as u64 + 40).sum()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::io::Write;

    use super::*;

    fn gzipped(text: &str) -> Vec<u8> {
        let mut z = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(text.as_bytes()).unwrap();
        z.finish().unwrap()
    }

    #[test]
    fn an_answer_is_found_by_its_question_as_it_was_stored() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.answers");
        let text =
            r#"{"/api/stats?":{"n":1.0},"/api/map?window=all&path=src%2Fa":[1,2],"/api/no?":null}"#;
        let kept = Stored::keep(&gzipped(text), &path).unwrap();
        for stored in [kept, Stored::open(&path).unwrap()] {
            let said = |question: &str| {
                stored
                    .get(question)
                    .map(|bytes| String::from_utf8(bytes).unwrap())
            };
            assert_eq!(said("/api/stats?").as_deref(), Some(r#"{"n":1.0}"#));
            assert_eq!(
                said("/api/map?path=src%2Fa&window=all").as_deref(),
                Some("[1,2]")
            );
            assert_eq!(said("/api/no?").as_deref(), Some("null"));
            assert_eq!(said("/api/people?"), None);
            assert!(stored.heap_bytes() > 0);
        }
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn anything_else_holds_no_answers() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.answers");
        assert!(Stored::keep(b"no gzip", &path).is_err());
        assert!(Stored::keep(&gzipped("[1]"), &path).is_err());
        assert!(Stored::open(&path).is_err());
        Stored::keep(&gzipped(r#"{"/api/stats?":{"n":1}}"#), &path).unwrap();
        let whole = std::fs::read(&path).unwrap();
        for len in [0, 8, 19, 21, whole.len() - 1] {
            std::fs::write(&path, whole.get(..len).unwrap()).unwrap();
            assert!(Stored::open(&path).is_err(), "{len} bytes");
        }
        assert!(Stored::default().get("/api/stats?").is_none());
    }
}
