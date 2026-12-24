use std::collections::HashMap;

use commitscape_core::{role_of, FileClass, FileId, Index, Role};

use super::NONE;
use crate::languages::Tongues;
use crate::roles::{is_lockfile, looks_generated};
use crate::spread::{spans, spread};

/// What a file's path and its row at HEAD say of it, by FileId: its Role, its class when it is at HEAD, whether its Lines Changed are left out (a lockfile, or a generated or vendored file), the language it is written in as a place in `languages` (0 for none), and where it is in `index.head`.
#[derive(Debug, Default)]
pub struct Files {
    pub role: Vec<Role>,
    pub class: Vec<Option<FileClass>>,
    pub skipped: Vec<bool>,
    pub language: Vec<u8>,
    pub head: Vec<u32>,
    pub languages: Vec<&'static str>,
}

impl Files {
    pub(super) fn read(index: &Index) -> Files {
        let files = index.paths.len();
        let mut class = vec![None; files];
        let mut head = vec![NONE; files];
        for (row, h) in (0u32..).zip(&index.head) {
            if let (Some(c), Some(slot)) =
                (class.get_mut(h.file.idx()), head.get_mut(h.file.idx()))
            {
                *c = Some(h.class);
                *slot = row;
            }
        }
        let parts = spread(spans(files, 4_000), |span| {
            let mut tongues = Tongues::default();
            let mut role = Vec::with_capacity(span.len());
            let mut skipped = Vec::with_capacity(span.len());
            let mut spoken = Vec::with_capacity(span.len());
            for f in span {
                let path = index.paths.path(FileId(f as u32));
                role.push(path.map_or(Role::Code, role_of));
                let generated = match class.get(f).copied().flatten() {
                    Some(c) => matches!(c, FileClass::Generated | FileClass::Vendored),
                    None => path.is_some_and(looks_generated),
                };
                skipped.push(generated || path.is_some_and(is_lockfile));
                spoken.push(path.and_then(|p| tongues.of(p)));
            }
            (role, skipped, spoken)
        });
        let mut out = Files {
            role: Vec::with_capacity(files),
            class,
            skipped: Vec::with_capacity(files),
            language: Vec::with_capacity(files),
            head,
            languages: Vec::new(),
        };
        let mut numbered: HashMap<&'static str, u8> = HashMap::new();
        for (role, skipped, spoken) in parts {
            out.role.extend_from_slice(&role);
            out.skipped.extend_from_slice(&skipped);
            for language in spoken {
                let n = match language {
                    Some(name) => *numbered.entry(name).or_insert_with(|| {
                        out.languages.push(name);
                        out.languages.len() as u8
                    }),
                    None => 0,
                };
                out.language.push(n);
            }
        }
        out
    }

    pub fn role_of(&self, file: FileId) -> Role {
        self.role.get(file.idx()).copied().unwrap_or(Role::Code)
    }

    /// Whether a file's Lines Changed are left out; so are those of a file the Index does not know.
    pub fn is_skipped(&self, file: FileId) -> bool {
        self.skipped.get(file.idx()).copied().unwrap_or(true)
    }

    /// The language of a file, by its place in a file's `language`.
    pub fn language_named(&self, n: u8) -> Option<&'static str> {
        self.languages.get(usize::from(n).checked_sub(1)?).copied()
    }

    pub fn heap_bytes(&self) -> usize {
        self.role.capacity() * size_of::<Role>()
            + self.class.capacity() * size_of::<Option<FileClass>>()
            + self.skipped.capacity()
            + self.language.capacity()
            + self.head.capacity() * size_of::<u32>()
            + self.languages.capacity() * size_of::<&'static str>()
    }
}
