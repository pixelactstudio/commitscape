use commitscape_core::{role_in, FileClass, FileId, Index, Role, Within};

use super::{Folders, NONE};
use crate::languages::{Tongues, Written};
use crate::roles::{is_generated_folder, is_generated_name, is_lockfile_name};
use crate::spread::{spans, spread};

/// What a file's path and its row at HEAD say of it, by FileId: its Role, its class when it is at HEAD, whether its Lines Changed are left out (a lockfile, or a generated or vendored file), the language it is written in as a place in `languages` counted from 1 (0 for none), whether it is data, and where it is in `index.head`.
#[derive(Debug, Default)]
pub struct Files {
    pub role: Vec<Role>,
    pub class: Vec<Option<FileClass>>,
    pub skipped: Vec<bool>,
    pub language: Vec<u8>,
    pub head: Vec<u32>,
    pub languages: Vec<&'static str>,
    data: Vec<bool>,
}

fn number_of(languages: &mut Vec<&'static str>, name: &'static str) -> u8 {
    let at = languages.iter().position(|&l| l == name);
    let at = at.unwrap_or_else(|| {
        languages.push(name);
        languages.len() - 1
    });
    at as u8 + 1
}

impl Files {
    fn with_room(files: usize) -> Files {
        Files {
            role: Vec::with_capacity(files),
            skipped: Vec::with_capacity(files),
            language: Vec::with_capacity(files),
            data: Vec::with_capacity(files),
            ..Files::default()
        }
    }

    pub(super) fn read(index: &Index, folders: &Folders) -> Files {
        let files = index.paths.len();
        let mut class = vec![None; files];
        let mut head = vec![NONE; files];
        for (row, h) in (0u32..).zip(&index.head) {
            if let (Some(c), Some(slot)) = (class.get_mut(h.file.idx()), head.get_mut(h.file.idx()))
            {
                *c = Some(h.class);
                *slot = row;
            }
        }
        let top = (Within::ROOT, false);
        let around = folders.handed_down(index, top, |(within, made), name| {
            (within.enter(name), made || is_generated_folder(name))
        });
        let parts = spread(spans(files, 4_000), |span| {
            let mut tongues = Tongues::default();
            let mut out = Files::with_room(span.len());
            for f in span {
                let file = FileId(f as u32);
                let folder = folders.of(file);
                let (within, made) = around.get(folder as usize).copied().unwrap_or(top);
                let path = index.paths.path(file).unwrap_or_default();
                let name = path.get(folders.end(folder)..).unwrap_or_default();
                let generated = match class.get(f).copied().flatten() {
                    Some(c) => matches!(c, FileClass::Generated | FileClass::Vendored),
                    None => made || is_generated_name(name),
                };
                let written = tongues.written(name);
                out.role.push(role_in(within, name));
                out.skipped.push(generated || is_lockfile_name(name));
                out.data.push(matches!(written, Written::Data));
                out.language.push(match written {
                    Written::Code(language) => number_of(&mut out.languages, language),
                    _ => 0,
                });
            }
            out
        });
        let mut out = Files {
            class,
            head,
            ..Files::with_room(files)
        };
        for part in parts {
            let mut numbers = vec![0];
            for &language in &part.languages {
                numbers.push(number_of(&mut out.languages, language));
            }
            let number = |&n: &u8| numbers.get(usize::from(n)).copied().unwrap_or(0);
            out.role.extend_from_slice(&part.role);
            out.skipped.extend_from_slice(&part.skipped);
            out.data.extend_from_slice(&part.data);
            out.language.extend(part.language.iter().map(number));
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

    /// Where the language a file is written in is in `languages`; None for data and for what no language is known of.
    pub fn language_at(&self, file: FileId) -> Option<usize> {
        usize::from(*self.language.get(file.idx())?).checked_sub(1)
    }

    /// Whether a file's name says it is data, such as JSON.
    pub fn is_data(&self, file: FileId) -> bool {
        self.data.get(file.idx()).copied().unwrap_or(false)
    }

    pub fn heap_bytes(&self) -> usize {
        self.role.capacity() * size_of::<Role>()
            + self.class.capacity() * size_of::<Option<FileClass>>()
            + self.skipped.capacity()
            + self.data.capacity()
            + self.language.capacity()
            + self.head.capacity() * size_of::<u32>()
            + self.languages.capacity() * size_of::<&'static str>()
    }
}
