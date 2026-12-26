use std::any::Any;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use commitscape_core::AuthorId;
use commitscape_metrics::facts::{Facts, Store};
use commitscape_metrics::{Analysis, Coupling, Mainline};
use commitscape_report::api;
use commitscape_report::pack::{read_pack, Pack, PackError};
use commitscape_report::sections::{Held, Input};

use crate::lru::SizedLru;
use crate::screens::Stored;
use crate::view::{Under, View};

const WINDOWS_KEPT: u64 = 8;

const UNDER_KEPT: u64 = 16;

const TAG_ROOM: usize = 320;

type WindowKey = (Option<i64>, i64);

type Kept<T> = Mutex<SizedLru<WindowKey, Arc<T>>>;

fn kept_or_made<T>(kept: &Kept<T>, a: &Analysis<'_>, make: impl FnOnce() -> T) -> Arc<T> {
    let window = a.window();
    let key = (window.from, window.to);
    if let Some(hit) = kept.lock().ok().and_then(|mut k| k.get(&key)) {
        return hit;
    }
    let made = Arc::new(make());
    if let Ok(mut k) = kept.lock() {
        k.insert(key, made.clone(), 1);
    }
    made
}

fn room(pack: &Pack) -> usize {
    Facts::room(&pack.index) + pack.releases.len() * TAG_ROOM
}

pub struct LoadedPack {
    pub key: String,
    pub pack: Pack,
    pub bytes: u64,
    pub screens: Stored,
    asked: AtomicBool,
    colours: HashMap<AuthorId, u8>,
    login_of: HashMap<AuthorId, String>,
    windows: Kept<api::Shared>,
    couplings: Kept<Coupling>,
    facts: OnceLock<Arc<Facts>>,
    view: OnceLock<View>,
    store: Store,
    unders: Mutex<SizedLru<String, Arc<Under>>>,
}

impl LoadedPack {
    /// Decodes a pack's bytes and readies what every answer from it shares.
    pub fn decode(key: &str, bytes: &[u8]) -> Result<LoadedPack, PackError> {
        let pack = read_pack(bytes)?;
        Ok(LoadedPack::of(key, pack))
    }

    /// Readies what every answer from a pack shares.
    pub fn of(key: &str, pack: Pack) -> LoadedPack {
        let colours = pack
            .colours
            .iter()
            .map(|&(id, colour)| (AuthorId(id), colour))
            .collect();
        let login_of = pack
            .logins
            .iter()
            .map(|(id, login)| (AuthorId(*id), login.clone()))
            .collect();
        LoadedPack {
            key: key.to_string(),
            bytes: (pack.heap_bytes() + room(&pack)) as u64,
            screens: Stored::default(),
            asked: AtomicBool::new(false),
            pack,
            colours,
            login_of,
            windows: Mutex::new(SizedLru::new(WINDOWS_KEPT)),
            couplings: Mutex::new(SizedLru::new(WINDOWS_KEPT)),
            facts: OnceLock::new(),
            view: OnceLock::new(),
            store: Store::default(),
            unders: Mutex::new(SizedLru::new(UNDER_KEPT)),
        }
    }

    /// How many steps `prepare` makes the shared parts in.
    pub const STEPS: usize = Facts::PARTS + 2;

    /// True the first time only: a question has now been asked of the pack.
    pub fn first_question(&self) -> bool {
        !self.asked.swap(true, Ordering::Relaxed)
    }

    /// Makes one step of the parts that answers share, if nobody has, so that later questions need not: whoever asks meanwhile makes their own and never waits. Steps go in order; nothing past the last.
    pub fn prepare(&self, step: usize) {
        let index = &self.pack.index;
        match step {
            0..Facts::PARTS => self.facts().make_aside(index, step),
            Facts::PARTS => self.view().ready_aside(index),
            _ if step == Facts::PARTS + 1 => {
                self.under("");
            }
            _ => {}
        }
    }

    /// The columns every answer over the pack's Mainline reads.
    pub fn facts(&self) -> &Facts {
        self.shared_facts()
    }

    fn shared_facts(&self) -> &Arc<Facts> {
        self.facts.get_or_init(|| {
            let limit = self.pack.options.max_changeset_size;
            Facts::of(&self.pack.index, self.mainline(), Some(limit))
        })
    }

    /// What the Site's view of the Stored Index held beside its columns.
    pub fn view(&self) -> &View {
        let made = || View::of(self.shared_facts().clone(), self.pack.anchor);
        self.view.get_or_init(made)
    }

    /// Something else worked out from all of the pack, once.
    pub fn keep<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Arc<T> {
        self.store.keep(make)
    }

    /// The commits under a path, worked out once and kept for the few paths most asked.
    pub fn under(&self, path: &str) -> Arc<Under> {
        let key = path.to_string();
        if let Some(hit) = self.unders.lock().ok().and_then(|mut u| u.get(&key)) {
            return hit;
        }
        let index = &self.pack.index;
        let files = self.view().files_under(index, path);
        let made = Arc::new(Under::of(index, self.facts(), files));
        if let Ok(mut u) = self.unders.lock() {
            u.insert(key, made.clone(), 1);
        }
        made
    }

    /// The pack's Mainline: the commits its default branch holds.
    pub fn mainline(&self) -> Mainline<'_> {
        Mainline::of(&self.pack.mainline)
    }

    /// A person's GitHub login, when it is known.
    pub fn login(&self, id: AuthorId) -> Option<&str> {
        self.login_of.get(&id).map(String::as_str)
    }

    /// A person as the screens show them: name, colour and GitHub login, never an email address.
    pub fn person(&self, id: AuthorId) -> api::PersonRef {
        api::PersonRef {
            id: id.0,
            name: self
                .pack
                .index
                .authors
                .get(id)
                .map(|a| a.name.to_string())
                .unwrap_or_default(),
            colour: self.colours.get(&id).copied(),
            login: self.login_of.get(&id).cloned(),
        }
    }

    /// The context the Report's screens are drawn in for one Window: lines shown once the Mainline's are counted, as the Site shows them, and no email address.
    pub fn context<'a>(&'a self, label: &'a str) -> api::Context<'a> {
        api::Context {
            window: label,
            colours: &self.colours,
            releases: &self.pack.releases,
            lines_counted: self.pack.lines_mainline,
            login_of: &self.login_of,
            emails: false,
        }
    }

    /// What the pack's Sections are worked out from, borrowing the colours and logins it already converted.
    pub fn section_input(&self) -> Input<'_> {
        Input::of_pack_with(
            &self.pack,
            Cow::Borrowed(&self.colours),
            Cow::Borrowed(&self.login_of),
        )
    }
}

impl Held for LoadedPack {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared> {
        kept_or_made(&self.windows, a, || api::Shared::of(a))
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        kept_or_made(&self.couplings, a, || {
            commitscape_report::sections::risk::coupled(a)
        })
    }

    fn store(&self) -> Option<&Store> {
        Some(&self.store)
    }
}
