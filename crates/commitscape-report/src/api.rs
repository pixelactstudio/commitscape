use std::collections::HashMap;
use std::sync::OnceLock;

use commitscape_core::{AuthorId, FileClass, FileId, Index, PersonTraits, Role};
use commitscape_metrics::facts::{clipped, Subjects};
use commitscape_metrics::spread::beside;
use commitscape_metrics::{
    compare_text, folder_label, report_offset, Analysis, Contributor, Coupling, DirectoryOwnership,
    HeldAlone, Mainline, Moment, Options, Ownership, Span, Window, Work, ON_MAINLINE,
};
use serde::Serialize;

use crate::lists::{cuts_lists, reads_rows, ListPage, Lists, Row};
use crate::presence::{Lasts, Presence};

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Meta {
    pub name: String,
    pub windows: Vec<String>,
    pub window: String,
    pub anchor: i64,
    pub history: String,
    pub lines: String,
    pub avatars: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub offset: Option<i32>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonRef {
    pub id: u32,
    pub name: String,
    pub colour: Option<u8>,
    pub login: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Overview {
    pub window: String,
    pub totals: Totals,
    pub languages: Vec<Language>,
    pub commits: u32,
    pub active_days: u32,
    pub first_day: i64,
    pub days: Vec<u32>,
    pub people: Vec<PersonCommits>,
    pub timeline: Vec<TimelineMoment>,
    pub facts: Vec<Fact>,
    pub code_age: Vec<QuarterLines>,
    pub lines_over_time: crate::over_time::LinesOverTime,
    pub quarters: Vec<crate::over_time::QuarterPeople>,
    pub basis: WindowBasis,
    pub lists: Lists,
    pub before: Option<Before>,
    pub months: Vec<crate::story::MonthPoint>,
    pub active_people: u32,
    pub people_months: Vec<Vec<u32>>,
    pub month_starts: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Before {
    pub commits: u32,
    pub people: Vec<PersonCommits>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Totals {
    pub commits: u64,
    pub merges: u64,
    pub people: u32,
    pub files: u32,
    pub code_files: u32,
    pub code_lines: u64,
    pub prose_lines: u64,
    pub first_commit: Option<i64>,
    pub last_commit: Option<i64>,
    pub off_mainline_commits: u64,
    pub off_mainline_people: u32,
    pub generated_files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Language {
    pub name: String,
    pub lines: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonCommits {
    pub person: PersonRef,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TimelineMoment {
    pub kind: String,
    pub time: i64,
    pub person: Option<PersonRef>,
    pub name: Option<String>,
    pub count: Option<u64>,
    pub until: Option<i64>,
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Fact {
    pub kind: String,
    pub value: f64,
    pub other: Option<f64>,
    pub subject: Option<String>,
    pub time: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct QuarterLines {
    pub year: i32,
    pub quarter: u32,
    pub lines: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Activity {
    pub window: String,
    pub first_day: i64,
    pub people: Vec<PersonRef>,
    pub days: Vec<Vec<u32>>,
    pub releases: Vec<Release>,
    pub week: Vec<Vec<u32>>,
    pub kinds: Vec<KindCount>,
    pub unclassified: u32,
    pub classified: Classified,
    pub scopes: Vec<ScopeCount>,
    pub scopes_total: u32,
    pub scoped_commits: u32,
    pub over_time: crate::over_time::ActivityOverTime,
    pub sizes: crate::over_time::CommitSizes,
    pub weeks: Vec<crate::story::WeekPoint>,
    pub offsets: Vec<crate::story::OffsetCount>,
    pub landed: Vec<u32>,
    pub kinds_before: Vec<KindCount>,
    pub apart: crate::story::Apart,
    pub line_sizes: Option<crate::over_time::CommitSizes>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Classified {
    pub commits: u32,
    pub prefix: u32,
    pub word: u32,
    pub files: u32,
    pub unclassified: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScopeCount {
    pub scope: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct KindsRead {
    pub classified: Classified,
    pub scopes: Vec<ScopeCount>,
    pub scopes_total: u32,
    pub scoped_commits: u32,
}

pub(crate) const SCOPES_LISTED: usize = 30;

/// How the Commit Kinds of some commits (merges left out) were found, by conventional prefix, first word, files or not at all, and their scopes, the 30 most used first with how many there are and how many commits have one.
pub fn kinds_read<'c>(
    index: &Index,
    commits: impl Iterator<Item = &'c commitscape_core::CommitMeta>,
) -> KindsRead {
    let mut out = KindsRead::default();
    let mut scopes: HashMap<String, u32> = HashMap::new();
    for c in commits.filter(|c| !c.is_merge()) {
        let subject = index.subject_of(c);
        let n = &mut out.classified;
        n.commits += 1;
        match commitscape_core::kind_by(c, subject) {
            commitscape_core::KindBy::Prefix => n.prefix += 1,
            commitscape_core::KindBy::Word => n.word += 1,
            commitscape_core::KindBy::Files => n.files += 1,
            commitscape_core::KindBy::Unclassified => n.unclassified += 1,
        }
        if let Some(scope) = commitscape_core::scope_of(subject) {
            out.scoped_commits += 1;
            *scopes.entry(scope).or_default() += 1;
        }
    }
    out.scopes_total = scopes.len() as u32;
    let mut scopes: Vec<ScopeCount> = scopes
        .into_iter()
        .map(|(scope, commits)| ScopeCount { scope, commits })
        .collect();
    scopes.sort_by(|x, y| {
        y.commits
            .cmp(&x.commits)
            .then_with(|| x.scope.cmp(&y.scope))
    });
    scopes.truncate(SCOPES_LISTED);
    out.scopes = scopes;
    out
}

fn kinds_in(a: &Analysis<'_>) -> (KindsRead, Vec<u32>) {
    let (subjects, span) = (a.subjects(), a.span());
    let mut by = [0u32; Subjects::STEPS.len()];
    for &step in subjects.by.get(span.clone()).unwrap_or_default() {
        if let Some(n) = by.get_mut(usize::from(step)) {
            *n += 1;
        }
    }
    let mut used = vec![0u32; subjects.scopes.len() + 1];
    for &scope in subjects.scope.get(span.clone()).unwrap_or_default() {
        if let Some(n) = used.get_mut(scope as usize) {
            *n += 1;
        }
    }
    let mut scopes: Vec<(u32, u32)> = (0u32..)
        .zip(used)
        .skip(1)
        .filter(|&(_, commits)| commits > 0)
        .collect();
    let scopes_total = scopes.len() as u32;
    let scoped_commits = scopes.iter().map(|s| s.1).sum();
    let order = |x: &(u32, u32), y: &(u32, u32)| {
        y.1.cmp(&x.1)
            .then_with(|| subjects.scope_named(x.0).cmp(&subjects.scope_named(y.0)))
    };
    if scopes.len() > SCOPES_LISTED {
        scopes.select_nth_unstable_by(SCOPES_LISTED, order);
        scopes.truncate(SCOPES_LISTED);
    }
    scopes.sort_unstable_by(order);
    let [prefix, word, files, unclassified] = by;
    let read = KindsRead {
        classified: Classified {
            commits: span.len() as u32,
            prefix,
            word,
            files,
            unclassified,
        },
        scopes: scopes
            .iter()
            .filter_map(|&(n, commits)| {
                Some(ScopeCount {
                    scope: subjects.scope_named(n)?.to_string(),
                    commits,
                })
            })
            .collect(),
        scopes_total,
        scoped_commits,
    };
    (read, scopes.into_iter().map(|s| s.0).collect())
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Release {
    pub name: String,
    pub time: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct KindCount {
    pub kind: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct People {
    pub window: String,
    pub people: Vec<PersonRow>,
    pub bots: Vec<PersonCommits>,
    pub suspects: Vec<Suspects>,
    pub basis: WindowBasis,
    pub bulk_commits: u32,
    pub max_changeset_size: u32,
    pub flow: crate::over_time::PeopleFlow,
    pub tenure: crate::over_time::Tenure,
    pub bus_factor: crate::over_time::BusFactorSet,
    pub first_timers: Vec<crate::over_time::FirstTimer>,
    pub lists: Lists,
    pub months: Vec<Vec<u32>>,
    pub month_starts: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Suspects {
    pub people: Vec<PersonRef>,
    pub mailmap: String,
    pub reason: String,
    pub commits: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WindowBasis {
    pub commits: u32,
    pub people: u32,
    pub wider: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonRow {
    pub person: PersonRef,
    pub commits: u32,
    pub co_authored: u32,
    pub active_days: u32,
    pub first: i64,
    pub last: i64,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub areas: u32,
    pub identities: u32,
    pub state: Option<Presence>,
    pub last_commit: Option<i64>,
    pub bulk: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Person {
    pub person: PersonRef,
    pub email: String,
    pub state: Presence,
    pub last_commit: Option<i64>,
    pub row: Option<PersonRow>,
    pub co_authored: u32,
    pub addresses: Vec<Address>,
    pub traits: Vec<String>,
    pub mailmap: String,
    pub first_day: i64,
    pub days: Vec<u32>,
    pub longest_streak: Option<u32>,
    pub work: Vec<PathCount>,
    pub areas: Vec<Area>,
    pub lists: Lists,
    pub kinds: Vec<KindCount>,
    pub roles: Vec<crate::story::RoleCount>,
    pub habits: Vec<crate::story::Habit>,
    pub works_with: Vec<WorkedWith>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WorkedWith {
    pub person: PersonRef,
    pub files: u32,
    pub commits: u32,
    pub state: Option<Presence>,
}

pub const WORKS_WITH_FILES: usize = 5;

pub const WORKS_WITH_OWNERS: usize = 10;

pub const WORKS_WITH_LISTED: usize = 20;

/// Who works on the same files as a person: the top owners (by commits in the Window) of the person's busiest files, the person left out, by how many of those files each shares and then by their commits in them.
pub fn works_with(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    lasts: &Lasts,
    id: AuthorId,
    work: &[commitscape_metrics::Churn],
) -> Vec<WorkedWith> {
    let mut by: HashMap<AuthorId, (u32, u32)> = HashMap::new();
    for w in work.iter().take(WORKS_WITH_FILES) {
        for o in a.owners_of(w.file).into_iter().take(WORKS_WITH_OWNERS) {
            if o.author != id {
                let e = by.entry(o.author).or_default();
                e.0 += 1;
                e.1 += o.commits;
            }
        }
    }
    let index = a.index();
    let mut out: Vec<WorkedWith> = by
        .into_iter()
        .map(|(p, (files, commits))| WorkedWith {
            person: cx.person(index, p),
            files,
            commits,
            state: Some(lasts.presence(p)),
        })
        .collect();
    out.sort_by(|x, y| {
        y.files
            .cmp(&x.files)
            .then(y.commits.cmp(&x.commits))
            .then_with(|| x.person.name.cmp(&y.person.name))
            .then(x.person.id.cmp(&y.person.id))
    });
    out.truncate(WORKS_WITH_LISTED);
    out
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Address {
    pub email: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PathCount {
    pub path: String,
    pub role: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Area {
    pub folder: String,
    pub theirs: u32,
    pub all: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MapLevel {
    pub path: String,
    pub children: Vec<MapBlock>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MapBlock {
    pub name: String,
    pub path: String,
    pub file: bool,
    pub role: Option<String>,
    pub lines: u64,
    pub files: u32,
    pub complexity: u64,
    pub hotspots: u32,
    pub churn: u32,
    pub last_touched: i64,
    pub owner: Option<PersonRef>,
    pub owner_state: Option<Presence>,
    pub inside: Vec<MapBlock>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct File {
    pub path: String,
    pub lines: Option<u32>,
    pub class: Option<String>,
    pub role: String,
    pub churn: u32,
    pub first_seen: Option<i64>,
    pub last_touched: Option<i64>,
    pub complexity: Option<u32>,
    pub complexity_mean: Option<f64>,
    pub owners: Vec<FileOwner>,
    pub coupled: Vec<Coupled>,
    pub coupled_commits: u32,
    pub commits: Vec<CommitLine>,
    pub size: Vec<SizePoint>,
    pub size_why: Option<String>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileOwner {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
    pub state: Option<Presence>,
    pub last_commit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SizePoint {
    pub start: i64,
    pub lines: i64,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Coupled {
    pub path: String,
    pub role: String,
    pub together: u32,
    pub degree: f64,
    pub share: f64,
    pub partner_share: f64,
    pub strength: crate::sections::risk::Strength,
    pub kind: crate::sections::risk::CouplingKind,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitLine {
    pub id: String,
    pub time: i64,
    pub person: Option<PersonRef>,
    pub subject: String,
    pub kind: String,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub released: Option<String>,
}

reads_rows! {
    PersonCommits: [], [];
    PersonRow: [], [];
    PathCount: [path], [role];
    Area: [folder], [];
    CommitLine: [], [];
    FileOwner: [], [];
    Coupled: [path], [role];
}

impl Row for MapBlock {
    fn json(&self) -> serde_json::Value {
        serde_json::to_value(self).unwrap_or_default()
    }

    fn is_under(&self, prefix: &str) -> bool {
        self.path.starts_with(prefix)
    }

    fn roles(&self) -> [Option<Role>; 2] {
        [self.role.as_deref().and_then(Role::of_word), None]
    }
}

cuts_lists!(Overview: people);
cuts_lists!(People: people);
cuts_lists!(Person: work, areas);
cuts_lists!(MapLevel: children);
cuts_lists!(File: commits, owners, coupled);

pub struct Context<'a> {
    pub window: &'a str,
    pub colours: &'a HashMap<AuthorId, u8>,
    pub releases: &'a [(String, i64)],
    pub lines_counted: bool,
    pub login_of: &'a HashMap<AuthorId, String>,
    pub emails: bool,
}

pub struct Shared {
    pub contributors: Vec<Contributor>,
    pub lasts: Lasts,
    ownership: OnceLock<Ownership>,
    held_alone: OnceLock<Vec<HeldAlone>>,
}

impl Shared {
    /// What several answers over one Window share: its contributors, and when each person last made a commit up to the Window's end.
    pub fn of(a: &Analysis<'_>) -> Shared {
        Shared {
            contributors: a.contributors(),
            lasts: Lasts::at_end(a),
            ownership: OnceLock::new(),
            held_alone: OnceLock::new(),
        }
    }

    /// The Ownership of the Window this was made for, which `a` is over, worked out the first time an answer asks for it.
    pub fn ownership(&self, a: &Analysis<'_>) -> &Ownership {
        if let Some(made) = self.ownership.get() {
            return made;
        }
        let made = a.ownership();
        self.ownership.get_or_init(|| made)
    }

    /// The folders that Ownership lists as held alone, found without working out who else made commits in each.
    pub fn held_alone(&self, a: &Analysis<'_>) -> &[HeldAlone] {
        if let Some(made) = self.held_alone.get() {
            return made;
        }
        let made = a.held_alone_in(a.span());
        self.held_alone.get_or_init(|| made)
    }

    /// The folders of that Ownership; none before it was asked for.
    pub fn directories(&self) -> &[DirectoryOwnership] {
        self.ownership.get().map_or(&[], |o| &o.directories)
    }
}

impl Context<'_> {
    pub(crate) fn person(&self, index: &Index, id: AuthorId) -> PersonRef {
        PersonRef {
            id: id.0,
            name: index
                .authors
                .get(id)
                .map(|a| a.name.to_string())
                .unwrap_or_default(),
            colour: self.colours.get(&id).copied(),
            login: self.login_of.get(&id).cloned(),
        }
    }
}

pub fn login_of(logins: &HashMap<String, AuthorId>) -> HashMap<AuthorId, String> {
    let mut out: HashMap<AuthorId, String> = HashMap::new();
    for (login, &id) in logins {
        let e = out.entry(id).or_insert_with(|| login.clone());
        if login < e {
            e.clone_from(login);
        }
    }
    out
}

pub fn colours(index: &Index) -> HashMap<AuthorId, u8> {
    let used = index.authors.used();
    let mut people: Vec<(u32, AuthorId)> = index
        .authors
        .iter()
        .filter(|(_, a)| !a.traits.is_bot())
        .map(|(id, a)| {
            let n = a
                .signatures
                .iter()
                .map(|s| used.get(s.idx()).copied().unwrap_or(0))
                .sum();
            (n, id)
        })
        .collect();
    people.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    people
        .into_iter()
        .take(8)
        .enumerate()
        .map(|(i, (_, id))| (id, i as u8))
        .collect()
}

pub fn logins(index: &Index, accounts: &HashMap<String, String>) -> HashMap<String, AuthorId> {
    let mut out = HashMap::new();
    for (id, a) in index.authors.iter() {
        for s in a.signatures {
            let Some(sig) = index.authors.signature(*s) else {
                continue;
            };
            let email = sig.email.to_ascii_lowercase();
            if let Some(login) = accounts.get(&email) {
                out.insert(login.to_ascii_lowercase(), id);
            }
            if let Some(local) = email.strip_suffix("@users.noreply.github.com") {
                let login = local.rsplit('+').next().unwrap_or(local);
                out.insert(login.to_string(), id);
            }
        }
    }
    out
}

/// The Report's Windows wider than the one `a` is over, narrowest first, each back from the same end.
pub fn wider_than(a: &Analysis<'_>) -> Vec<(Span, Window)> {
    let now = a.window();
    let Some(from) = now.from else {
        return Vec::new();
    };
    Span::EVERY
        .iter()
        .map(|&s| (s, s.window(now.to)))
        .filter(|(_, w)| w.from.is_none_or(|f| f < from))
        .collect()
}

/// The narrowest Report Window wider than the one `a` is over in which `enough` holds; None when none does.
pub fn wider_where(a: &Analysis<'_>, enough: impl Fn(&Analysis<'_>) -> bool) -> Option<String> {
    wider_than(a)
        .into_iter()
        .find(|&(_, window)| enough(&a.over(window)))
        .map(|(span, _)| span.label().to_string())
}

/// The Window of the same length that ends where `a`'s starts; None when `a`'s has no start.
pub fn before_of<'i>(a: &Analysis<'i>) -> Option<Analysis<'i>> {
    let now = a.window();
    let from = now.from?;
    Some(a.over(Window {
        from: Some(from - (now.to - from)),
        to: from - 1,
    }))
}

/// What a Window held (its Commit count and its people), and the narrowest wider Window with a commit when it held none.
pub fn window_basis(a: &Analysis<'_>, people: u32) -> WindowBasis {
    let commits = a.commit_count();
    WindowBasis {
        commits,
        people,
        wider: if commits == 0 {
            wider_where(a, |w| w.commit_count() > 0)
        } else {
            None
        },
    }
}

/// The word a file's class goes by in an answer.
pub fn class_word(class: FileClass) -> &'static str {
    match class {
        FileClass::Source => "source",
        FileClass::Prose => "prose",
        FileClass::Generated => "generated",
        FileClass::Vendored => "vendored",
        FileClass::Binary => "binary",
        FileClass::Symlink => "symlink",
    }
}

/// The Role of a file's path as answers write it.
pub fn role_word(path: &[u8]) -> String {
    commitscape_metrics::role_of(path).word().to_string()
}

fn percent(part: u64, whole: u64) -> f64 {
    if whole == 0 {
        0.0
    } else {
        (part as f64 * 100.0 / whole as f64).round()
    }
}

impl Overview {
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, shared: &Shared) -> Overview {
        let index: &Index = a.index();
        let contributors = &shared.contributors;
        let path = |f| index.paths.path_lossy(f);
        let commits = a.span().len();
        let by_commit = || {
            let (pulse, moments) = (a.pulse(None), a.timeline(cx.releases));
            let periods = crate::over_time::Periods::of(a);
            let lines = crate::over_time::lines_over_time(a, cx.lines_counted, &periods);
            let months = crate::story::months(a, cx.lines_counted);
            let quarters = crate::over_time::quarters(a, cx.lines_counted);
            (pulse, moments, lines, months, quarters)
        };
        let at_head = || (a.totals(), a.languages(), a.code_age(), a.stalest());
        let by_person = || {
            let before = before_of(a).map(|b| Before {
                commits: b.commit_count(),
                people: b
                    .contributors()
                    .iter()
                    .map(|c| PersonCommits {
                        person: cx.person(index, c.author),
                        commits: c.commits,
                    })
                    .collect(),
            });
            let listed: Vec<AuthorId> = contributors.iter().map(|c| c.author).collect();
            (before, crate::story::person_months(a, &listed), a.hottest())
        };
        let (
            (pulse, moments, lines_over_time, months, quarters),
            ((t, languages, code_age, stalest), (before, by_month, hottest)),
        ) = beside(commits, by_commit, || beside(commits, at_head, by_person));
        let (month_starts, people_months) = by_month;

        let timeline = moments
            .into_iter()
            .map(|m| {
                let mut out = TimelineMoment {
                    kind: String::new(),
                    time: m.time(),
                    person: None,
                    name: None,
                    count: None,
                    until: None,
                    from: None,
                    to: None,
                };
                match m {
                    Moment::FirstCommit { author, .. } => {
                        out.kind = "first_commit".into();
                        out.person = author.map(|p| cx.person(index, p));
                    }
                    Moment::Release { name, .. } => {
                        out.kind = "release".into();
                        out.name = Some(name);
                    }
                    Moment::Joined { author, .. } => {
                        out.kind = "joined".into();
                        out.person = Some(cx.person(index, author));
                    }
                    Moment::Left { author, .. } => {
                        out.kind = "left".into();
                        out.person = Some(cx.person(index, author));
                    }
                    Moment::BusiestDay { commits, .. } => {
                        out.kind = "busiest_day".into();
                        out.count = Some(u64::from(commits));
                    }
                    Moment::Cleanup {
                        author, removed, ..
                    } => {
                        out.kind = "cleanup".into();
                        out.person = author.map(|p| cx.person(index, p));
                        out.count = Some(removed);
                    }
                    Moment::Quiet { until, .. } => {
                        out.kind = "quiet".into();
                        out.until = Some(until);
                    }
                    Moment::LanguageShift { from, to, .. } => {
                        out.kind = "language_shift".into();
                        out.from = Some(from.to_string());
                        out.to = Some(to.to_string());
                    }
                }
                out
            })
            .collect();

        let mut facts = Vec::new();
        let total = u64::from(pulse.commits);
        let fact = |kind: &str, value: f64| Fact {
            kind: kind.to_string(),
            value,
            other: None,
            subject: None,
            time: None,
        };
        if total >= 20 {
            let night = u64::from(pulse.night());
            let weekend = u64::from(pulse.weekend());
            if night * 4 >= total {
                facts.push(fact("night", percent(night, total)));
            }
            if weekend * 10 >= total * 3 {
                facts.push(fact("weekend", percent(weekend, total)));
            }
            if let Some((day, n)) = pulse.busiest_day {
                let usual = total as f64 / f64::from(pulse.active_days.max(1));
                if n >= 10 && f64::from(n) >= 5.0 * usual {
                    facts.push(Fact {
                        other: Some((usual * 10.0).round() / 10.0),
                        time: Some(a.day_start(day)),
                        ..fact("busiest_day", f64::from(n))
                    });
                }
            }
            if let Some(s) = pulse.longest_streak.filter(|s| s.days >= 21) {
                facts.push(Fact {
                    time: Some(a.day_start(s.first_day)),
                    ..fact("streak", f64::from(s.days))
                });
            }
            let of = |w: Work| {
                pulse
                    .work
                    .iter()
                    .find(|x| x.work == w)
                    .map_or(0, |x| x.commits)
            };
            let (fixes, features) = (of(Work::Fix), of(Work::Feature));
            if fixes >= 10 && fixes >= 2 * features {
                facts.push(Fact {
                    other: Some(f64::from(features)),
                    ..fact("fixes", f64::from(fixes))
                });
            }
            if let Some(c) = hottest {
                if u64::from(c.commits) * 5 >= total {
                    facts.push(Fact {
                        subject: Some(path(c.file)),
                        other: Some(total as f64),
                        ..fact("hottest_file", f64::from(c.commits))
                    });
                }
            }
        }
        if let Some(l) = a.largest_file().filter(|l| l.loc >= 5_000) {
            facts.push(Fact {
                subject: Some(path(l.file)),
                ..fact("biggest_file", f64::from(l.loc))
            });
        }
        if let Some(s) = stalest.filter(|s| s.days >= 3 * 365) {
            facts.push(Fact {
                subject: Some(path(s.file)),
                ..fact("untouched", s.days as f64)
            });
        }

        let active_people = shared.lasts.actives(index).count() as u32;
        Overview {
            before,
            months,
            active_people,
            people_months,
            month_starts,
            window: cx.window.to_string(),
            totals: Totals {
                commits: t.commits,
                merges: t.merges,
                people: t.people as u32,
                files: t.files,
                code_files: t.code_files,
                code_lines: t.code_lines,
                prose_lines: t.prose_lines,
                first_commit: t.first_commit,
                last_commit: t.last_commit,
                off_mainline_commits: t.off_mainline_commits,
                off_mainline_people: t.off_mainline_people as u32,
                generated_files: t.generated_files,
            },
            languages: languages
                .languages
                .iter()
                .map(|l| Language {
                    name: l.name.to_string(),
                    lines: l.lines,
                })
                .collect(),
            commits: pulse.commits,
            active_days: pulse.active_days,
            first_day: pulse.first_day,
            days: pulse.days.clone(),
            people: contributors
                .iter()
                .map(|c| PersonCommits {
                    person: cx.person(index, c.author),
                    commits: c.commits,
                })
                .collect(),
            lists: people_capped(a.activity().2 as usize, contributors.len()),
            basis: window_basis(a, a.activity().1),
            lines_over_time,
            quarters,
            timeline,
            facts,
            code_age: code_age
                .iter()
                .map(|q| QuarterLines {
                    year: q.year as i32,
                    quarter: q.quarter,
                    lines: q.lines,
                })
                .collect(),
        }
    }
}

/// The Mainline bits narrowed to one person's commits on it, so an answer of a Window counts only theirs. One more bit past the last commit keeps the Mainline known when they have none.
pub fn person_bits(index: &Index, bits: &[u8], person: AuthorId) -> Vec<u8> {
    let mainline = Mainline::of(bits);
    let mut out: Vec<u8> = index
        .commits
        .iter()
        .enumerate()
        .map(|(at, c)| {
            let b = bits.get(at).copied().unwrap_or(0);
            if mainline.holds(at) && index.author_of(c) == Some(person) {
                b | ON_MAINLINE
            } else {
                b & !ON_MAINLINE
            }
        })
        .collect();
    out.push(ON_MAINLINE);
    out
}

impl Activity {
    /// One person's Activity in a Window: every count over their Mainline commits only, and what is counted apart for leaving the default branch over their commits only. Never when they work: no week rhythm and no clocks.
    pub fn of_person(
        index: &Index,
        bits: &[u8],
        window: Window,
        options: Options,
        cx: &Context<'_>,
        person: AuthorId,
    ) -> Activity {
        let narrowed = person_bits(index, bits, person);
        let offset = report_offset(index, Mainline::of(bits));
        let a = Analysis::once(index, &narrowed, window, options, offset);
        let mut out = Activity::of(&a, cx, &Shared::of(&a));
        let full = Mainline::of(bits);
        let start = window
            .from
            .map_or(0, |f| index.commits.partition_point(|c| c.time < f));
        let end = index.commits.partition_point(|c| c.time <= window.to);
        let off = index
            .commits
            .get(start..end.max(start))
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .filter(|&(n, c)| {
                !c.is_merge() && index.author_of(c) == Some(person) && !full.holds(start + n)
            })
            .count() as u32;
        let on = out.days.iter().any(|d| d.iter().any(|&n| n > 0));
        out.apart.off_mainline = off;
        out.apart.off_mainline_people = u32::from(off > 0 && !on);
        out.week = Vec::new();
        out.offsets = Vec::new();
        out
    }

    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, shared: &Shared) -> Activity {
        let index = a.index();
        let window = a.window();
        let commits = a.span().len();
        let by_day = || {
            let pulse = a.pulse(None);
            let split = a.commits_by_person_in(&pulse, &shared.contributors, 5);
            let days = pulse.days.len();
            let weeks = crate::story::weeks(a, pulse.first_day, days, cx.lines_counted);
            (pulse, split, weeks)
        };
        let by_kind = || {
            let (read, scopes) = kinds_in(a);
            let periods = crate::over_time::Periods::of(a);
            let over_time = crate::over_time::activity_over_time(a, &periods, &scopes);
            (read, over_time)
        };
        let by_size = || {
            let line_sizes = crate::story::line_sizes(a, cx.lines_counted);
            (crate::over_time::sizes(a), line_sizes)
        };
        let by_clock = || {
            let kinds_before = before_of(a)
                .map(|b| crate::story::kinds_of(&b.work(), false))
                .unwrap_or_default();
            let (offsets, landed) = (crate::story::offsets(a), crate::story::landed(a));
            (offsets, landed, crate::story::apart(a), kinds_before)
        };
        let (
            ((pulse, split, weeks), (sizes, line_sizes)),
            ((read, over_time), (offsets, landed, apart, kinds_before)),
        ) = beside(
            commits,
            || beside(commits, by_day, by_size),
            || beside(commits, by_kind, by_clock),
        );
        let mut releases: Vec<Release> = cx
            .releases
            .iter()
            .filter(|(_, time)| window.contains(*time))
            .map(|(name, time)| Release {
                name: name.clone(),
                time: *time,
            })
            .collect();
        releases.sort_by_key(|r| r.time);

        let total = pulse.commits;
        let unclassified = pulse
            .work
            .iter()
            .find(|w| w.work == Work::Unclassified)
            .map_or(0, |w| w.commits);
        let kinds = if total == 0 || unclassified * 2 > total {
            Vec::new()
        } else {
            crate::story::kinds_of(&pulse.work, false)
        };
        Activity {
            window: cx.window.to_string(),
            first_day: split.first_day,
            people: split.people.iter().map(|&p| cx.person(index, p)).collect(),
            days: split.days,
            releases,
            week: pulse.week.iter().map(|d| d.to_vec()).collect(),
            kinds,
            unclassified,
            classified: read.classified,
            scopes: read.scopes,
            scopes_total: read.scopes_total,
            scoped_commits: read.scoped_commits,
            over_time,
            sizes,
            weeks,
            offsets,
            landed,
            kinds_before,
            apart,
            line_sizes,
        }
    }
}

impl People {
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, shared: &Shared) -> People {
        let index = a.index();
        let contributors = &shared.contributors;
        let commits = a.span().len();
        let rows = || {
            let lasts = lasts_of(a);
            let bulk = crate::over_time::bulk_by_person(a);
            let lines = if cx.lines_counted {
                a.lines_made()
            } else {
                Vec::new()
            };
            let mut areas = vec![0u32; index.authors.len()];
            for held in shared.held_alone(a) {
                if let Some(many) = areas.get_mut(held.person.idx()) {
                    *many += 1;
                }
            }
            let rows: Vec<PersonRow> = contributors
                .iter()
                .map(|c| {
                    let done = Done {
                        lines: lines.get(c.author.idx()).copied().unwrap_or_default(),
                        areas: areas.get(c.author.idx()).copied().unwrap_or(0),
                        bulk: bulk.get(c.author.idx()).copied().unwrap_or(0),
                    };
                    row(index, cx, c, done, &lasts)
                })
                .collect();
            (rows, bulk.iter().sum::<u32>())
        };
        let stays = || {
            let spells = crate::over_time::Spells::of(a);
            let tenure = crate::over_time::tenure(a, contributors, &spells);
            let first_timers = crate::over_time::first_timers(a, cx, contributors, &spells);
            (crate::over_time::flow(a, cx, &spells), tenure, first_timers)
        };
        let found = || {
            let listed: Vec<AuthorId> = contributors.iter().map(|c| c.author).collect();
            let months = crate::story::person_months(a, &listed);
            (months, crate::story::SuspectedPeople::of(a))
        };
        let ((rows, bulk_commits), (stays, found)) =
            beside(commits, rows, || beside(commits, stays, found));
        let (flow, tenure, first_timers) = stays;
        let ((month_starts, months), suspects) = found;
        let (_, made, everyone) = a.activity();
        People {
            months,
            month_starts,
            window: cx.window.to_string(),
            bulk_commits,
            max_changeset_size: a.options().max_changeset_size,
            flow,
            tenure,
            bus_factor: crate::over_time::bus_factor_set(a, cx, contributors),
            first_timers,
            lists: people_capped(everyone as usize, rows.len()),
            basis: window_basis(a, made),
            people: rows,
            bots: a
                .bots()
                .iter()
                .map(|b| PersonCommits {
                    person: cx.person(index, b.author),
                    commits: b.commits,
                })
                .collect(),
            suspects: suspects
                .0
                .iter()
                .map(|g| Suspects {
                    people: g.people.iter().map(|&p| cx.person(index, p)).collect(),
                    reason: g.reason(cx.login_of).to_string(),
                    commits: g.commits.clone(),
                    mailmap: if cx.emails {
                        mailmap_joining(index, &g.people)
                    } else {
                        String::new()
                    },
                })
                .collect(),
        }
    }
}

/// Each person's last default-branch commit, authored or co-authored, up to the end of `a`'s Window, which is the anchor for the Report's Windows.
pub fn lasts_of(a: &Analysis<'_>) -> Lasts {
    Lasts::with_co_authors(a)
}

/// The `.mailmap` lines that would join suspected duplicates into the one of them with most commits.
pub fn mailmap_joining(index: &Index, people: &[AuthorId]) -> String {
    let used = index.authors.used();
    let commits = |id: AuthorId| -> u32 {
        index
            .authors
            .get(id)
            .map(|a| {
                a.signatures
                    .iter()
                    .map(|s| used.get(s.idx()).copied().unwrap_or(0))
                    .sum()
            })
            .unwrap_or(0)
    };
    let Some(&keep) = people
        .iter()
        .max_by(|&&x, &&y| commits(x).cmp(&commits(y)).then(y.cmp(&x)))
    else {
        return String::new();
    };
    let Some(main) = index.authors.get(keep) else {
        return String::new();
    };
    people
        .iter()
        .filter(|&&p| p != keep)
        .flat_map(|&p| index.authors.addresses_of(p))
        .filter(|(e, _)| !e.eq_ignore_ascii_case(main.email))
        .map(|(e, _)| format!("{} <{}> <{e}>\n", main.name, main.email))
        .collect()
}

fn people_capped(people: usize, listed: usize) -> Lists {
    if people > listed {
        Lists::from([("people".to_string(), ListPage::capped(people, listed))])
    } else {
        Lists::new()
    }
}

struct Done {
    lines: (u64, u64),
    areas: u32,
    bulk: u32,
}

fn row(index: &Index, cx: &Context<'_>, c: &Contributor, done: Done, lasts: &Lasts) -> PersonRow {
    PersonRow {
        person: cx.person(index, c.author),
        commits: c.commits,
        co_authored: c.co_authored,
        active_days: c.active_days,
        first: c.first,
        last: c.last,
        lines_added: cx.lines_counted.then_some(done.lines.0),
        lines_removed: cx.lines_counted.then_some(done.lines.1),
        areas: done.areas,
        identities: address_count(index, c.author).max(1),
        state: Some(lasts.presence(c.author)),
        last_commit: lasts.last(c.author),
        bulk: done.bulk,
    }
}

fn address_count(index: &Index, person: AuthorId) -> u32 {
    let signatures = index.authors.get(person).map(|a| a.signatures);
    let mut found: Vec<&str> = Vec::new();
    for s in signatures.unwrap_or_default() {
        let Some(signature) = index.authors.signature(*s) else {
            continue;
        };
        if !found
            .iter()
            .any(|e| e.eq_ignore_ascii_case(signature.email))
        {
            found.push(signature.email);
        }
    }
    found.len() as u32
}

impl Person {
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, shared: &Shared, id: AuthorId) -> Option<Person> {
        let index = a.index();
        let author = index.authors.get(id)?;
        let lasts = lasts_of(a);
        let commits = a.span().len();
        let own = || {
            let (roles, habits) = (crate::story::roles_of(a, id), crate::story::habits(a, id));
            (a.pulse(Some(id)), roles, habits)
        };
        let held = || -> Vec<Area> {
            let path = |h: &HeldAlone| a.tree().path(index, h.node);
            let all = shared.held_alone(a).iter();
            let mut own: Vec<&HeldAlone> = all.filter(|h| h.person == id).collect();
            own.sort_by(|x, y| {
                let by_path = || compare_text(path(x), path(y));
                y.commits.cmp(&x.commits).then_with(by_path)
            });
            let area = |h: &HeldAlone| Area {
                folder: folder_label(path(h)),
                theirs: h.theirs,
                all: h.commits,
            };
            own.into_iter().map(area).collect()
        };
        let touched = || {
            let work = a.work_of(id);
            let works_with = works_with(a, cx, &lasts, id, &work);
            (work, works_with)
        };
        let ((pulse, roles, habits), (areas, (work, works_with))) =
            beside(commits, own, || beside(commits, held, touched));
        let row = shared
            .contributors
            .iter()
            .find(|c| c.author == id)
            .map(|c| {
                let mut done = Done {
                    lines: (0, 0),
                    areas: areas.len() as u32,
                    bulk: 0,
                };
                for &p in a.by_author().within(id.idx(), a.span()) {
                    let p = p as usize;
                    done.bulk += u32::from(!a.track().is_counted(p));
                    if let Some((added, removed)) = a.shape().lines_at(p) {
                        done.lines.0 += added;
                        done.lines.1 += removed;
                    }
                }
                row(index, cx, c, done, &lasts)
            });
        let traits = [
            (PersonTraits::SAME_NAME, "same_name"),
            (PersonTraits::SAME_ACCOUNT, "same_account"),
            (PersonTraits::SAME_LOGIN, "same_login"),
            (PersonTraits::KEPT_APART, "kept_apart"),
            (PersonTraits::BOT, "bot"),
        ]
        .iter()
        .filter(|(t, _)| author.traits.contains(*t))
        .map(|(_, w)| w.to_string())
        .collect();
        Some(Person {
            person: cx.person(index, id),
            email: if cx.emails {
                author.email.to_string()
            } else {
                String::new()
            },
            state: lasts.presence(id),
            last_commit: lasts.last(id),
            co_authored: row.as_ref().map_or(0, |r| r.co_authored),
            row,
            addresses: if cx.emails {
                index
                    .authors
                    .addresses_of(id)
                    .into_iter()
                    .map(|(email, commits)| Address { email, commits })
                    .collect()
            } else {
                Vec::new()
            },
            traits,
            mailmap: if cx.emails {
                index.authors.mailmap_lines(id)
            } else {
                String::new()
            },
            first_day: pulse.first_day,
            days: pulse.days,
            longest_streak: pulse.longest_streak.map(|s| s.days),
            works_with,
            work: work
                .iter()
                .map(|w| PathCount {
                    path: index.paths.path_lossy(w.file),
                    role: a.files().role_of(w.file).word().to_string(),
                    commits: w.commits,
                })
                .collect(),
            lists: Lists::new(),
            kinds: crate::story::kinds_of(&pulse.work, true),
            roles,
            habits,
            areas,
        })
    }
}

const INSIDE_SHOWN: usize = 40;

impl MapLevel {
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, shared: &Shared, path: &str) -> Option<MapLevel> {
        let index = a.index();
        let tree = a.tree();
        let at = tree.find(index, path)?;
        let own = tree.largest(index, at, usize::MAX);
        let inside = |&node: &u32| tree.largest(index, node, INSIDE_SHOWN);
        let inside: Vec<Vec<u32>> = own.iter().map(inside).collect();
        let nodes: Vec<u32> = own
            .iter()
            .zip(&inside)
            .flat_map(|(&c, inside)| std::iter::once(c).chain(inside.iter().copied()))
            .collect();
        let mut hot = vec![0u32; tree.len()];
        for f in crate::sections::folders::hot_files(a) {
            let leaf = tree.leaf.get(f.idx()).copied();
            for node in leaf.into_iter().flat_map(|leaf| tree.up(leaf)) {
                if let Some(many) = hot.get_mut(node as usize) {
                    *many += 1;
                }
            }
        }
        let lossy = |bytes: &[u8]| String::from_utf8_lossy(bytes).into_owned();
        let mut blocks = nodes.iter().zip(a.used_in(&nodes)).map(|(&node, used)| {
            let n = node as usize;
            let (churn, owner) = used;
            let file = tree.file.get(n).filter(|_| !tree.is_folder(node));
            MapBlock {
                name: lossy(tree.name(index, node)),
                path: lossy(tree.path(index, node)),
                file: file.is_some(),
                role: file.map(|&f| a.files().role_of(FileId(f)).word().to_string()),
                lines: tree.lines.get(n).copied().unwrap_or(0),
                files: tree.files.get(n).copied().unwrap_or(0),
                complexity: tree.complexity.get(n).copied().unwrap_or(0),
                hotspots: hot.get(n).copied().unwrap_or(0),
                churn,
                last_touched: tree.touched.get(n).copied().unwrap_or(0),
                owner: owner.map(|o| cx.person(index, o.author)),
                owner_state: owner.map(|o| shared.lasts.presence(o.author)),
                inside: Vec::new(),
            }
        });
        let children = inside
            .iter()
            .filter_map(|inside| {
                let mut block = blocks.next()?;
                block.inside = blocks.by_ref().take(inside.len()).collect();
                Some(block)
            })
            .collect();
        Some(MapLevel {
            path: path.to_string(),
            children,
            lists: Lists::new(),
        })
    }
}

/// The newest file whose path is or was `path`.
pub(crate) fn file_named(index: &Index, path: &str) -> Option<FileId> {
    let lossy = path.contains(char::REPLACEMENT_CHARACTER);
    (0..index.paths.len() as u32).rev().map(FileId).find(|&f| {
        index
            .paths
            .path(f)
            .is_some_and(|p| p == path.as_bytes() || (lossy && String::from_utf8_lossy(p) == path))
    })
}

/// A file's size over time from its Lines Changed: one point per month it changed in, its lines at the end of that month, counted from its first commit on; empty with the reason when some of its changes have no line counts.
pub fn size_of(
    a: &Analysis<'_>,
    file: FileId,
    lines_counted: bool,
) -> (Vec<SizePoint>, Option<String>) {
    if !lines_counted {
        return (
            Vec::new(),
            Some("lines were not counted for this Report".to_string()),
        );
    }
    let (index, track) = (a.index(), a.track());
    let mut lines: i64 = 0;
    let mut out: Vec<SizePoint> = Vec::new();
    let mut last = None;
    for &p in clipped(a.by_file().of(file.idx()), &a.until()) {
        if last.replace(p) == Some(p) {
            continue;
        }
        let p = p as usize;
        let changes = track.changes(index, p);
        let (Some(change), Some(&time)) =
            (changes.iter().find(|ch| ch.file == file), track.time.get(p))
        else {
            continue;
        };
        let Some(delta) = change.lines() else {
            return (
                Vec::new(),
                Some("some of its changes have no line counts".to_string()),
            );
        };
        lines = (lines + i64::from(delta.added) - i64::from(delta.removed)).max(0);
        let start = commitscape_core::Month::of(a.clock(time)).start();
        match out.last_mut() {
            Some(p) if p.start == start => {
                p.lines = lines;
                p.commits += 1;
            }
            _ => out.push(SizePoint {
                start,
                lines,
                commits: 1,
            }),
        }
    }
    (out, None)
}

impl File {
    /// The screen of the file whose path is `path` now, or was when it was deleted: its Role, Complexity and size over time, every person who changed it in the Window with their share and whether they are still Active, its commits newest first (with the release each shipped in left for `releases::fill_released`); the files it changes with are worked out from its own commits in the Window, and the Window's Change Coupling `coupling` (as the Risk map lists it, worked out once by the caller) only says which of them are in one group with it.
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, coupling: &Coupling, path: &str) -> Option<File> {
        let index = a.index();
        let id = file_named(index, path)?;
        let head = a
            .files()
            .head
            .get(id.idx())
            .and_then(|&row| index.head.get(row as usize));
        let history = a.history_of(id);
        let (coupled_commits, coupled) =
            crate::sections::risk::coupling::file_partners(a, coupling, id);
        let touching = a.commits_touching(&[id]);
        let lasts = Lasts::at_end(a);
        let owners = a.owners_of(id);
        let counted = (touching.len() as u32).max(owners.iter().map(|o| o.commits).sum());
        let (size, size_why) = size_of(a, id, cx.lines_counted);
        let code = head.is_some_and(|h| h.class.is_code());
        Some(File {
            path: path.to_string(),
            lines: head.map(|h| h.loc),
            class: head.map(|h| class_word(h.class).to_string()),
            role: role_word(index.paths.path(id).unwrap_or_default()),
            churn: a.churn_of(id),
            first_seen: history.map(|h| h.first_seen),
            last_touched: history.map(|h| h.last_touched),
            complexity: head.filter(|_| code).map(|h| h.indent_levels),
            complexity_mean: head
                .filter(|_| code)
                .map(|h| (f64::from(h.indent_mean) * 100.0).round() / 100.0),
            owners: owners
                .iter()
                .map(|o| FileOwner {
                    person: cx.person(index, o.author),
                    commits: o.commits,
                    share: if counted == 0 {
                        0.0
                    } else {
                        (f64::from(o.commits) / f64::from(counted) * 1000.0).round() / 1000.0
                    },
                    state: Some(lasts.presence(o.author)),
                    last_commit: lasts.last(o.author),
                })
                .collect(),
            coupled,
            coupled_commits,
            commits: touching
                .into_iter()
                .map(|c| {
                    let delta = index
                        .changes_of(c)
                        .iter()
                        .find(|ch| ch.file == id)
                        .and_then(|ch| ch.lines())
                        .filter(|_| cx.lines_counted);
                    CommitLine {
                        id: c.id.to_string(),
                        time: c.time,
                        person: index.author_of(c).map(|p| cx.person(index, p)),
                        subject: index.subject_of(c).to_string(),
                        kind: c.kind.label().to_string(),
                        added: delta.map(|d| d.added),
                        removed: delta.map(|d| d.removed),
                        released: None,
                    }
                })
                .collect(),
            size,
            size_why,
            lists: Lists::new(),
        })
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitList {
    pub link: Option<String>,
    pub lines: bool,
    pub kinds: Vec<String>,
    pub people: Vec<CommitPerson>,
    pub ids: Vec<String>,
    pub times: Vec<i64>,
    pub landed: Vec<i64>,
    pub offsets: Vec<i16>,
    pub person: Vec<u32>,
    pub subjects: Vec<String>,
    pub kind: Vec<u8>,
    pub scopes: Vec<String>,
    pub scope: Vec<Option<u32>>,
    pub merge: Vec<bool>,
    pub mainline: Vec<bool>,
    pub files: Vec<u32>,
    pub added: Vec<Option<u32>>,
    pub removed: Vec<Option<u32>>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitPerson {
    pub person: PersonRef,
    pub emails: Vec<String>,
}

impl CommitList {
    /// Every commit of the Index, newest first by when it landed (its committer time, `landed`), with its author time in `times`, each marked as on the default branch or not: `mainline` holds the Mainline bits aligned with `index.commits`, and with none known every commit is marked as on it.
    pub fn of(
        index: &Index,
        mainline: &[u8],
        cx: &Context<'_>,
        link: Option<&str>,
        emails: bool,
    ) -> CommitList {
        let on = commitscape_metrics::Mainline::of(mainline);
        let mut out = CommitList {
            link: link.map(str::to_string),
            lines: cx.lines_counted,
            kinds: commitscape_core::CommitKind::EVERY
                .iter()
                .map(|k| k.label().to_string())
                .collect(),
            people: Vec::new(),
            ids: Vec::with_capacity(index.commits.len()),
            times: Vec::with_capacity(index.commits.len()),
            landed: Vec::with_capacity(index.commits.len()),
            offsets: Vec::with_capacity(index.commits.len()),
            person: Vec::with_capacity(index.commits.len()),
            subjects: Vec::with_capacity(index.commits.len()),
            kind: Vec::with_capacity(index.commits.len()),
            scopes: Vec::new(),
            scope: Vec::with_capacity(index.commits.len()),
            merge: Vec::with_capacity(index.commits.len()),
            mainline: Vec::with_capacity(index.commits.len()),
            files: Vec::with_capacity(index.commits.len()),
            added: Vec::with_capacity(index.commits.len()),
            removed: Vec::with_capacity(index.commits.len()),
        };
        let mut seen: HashMap<Option<AuthorId>, u32> = HashMap::new();
        let mut scoped: HashMap<String, u32> = HashMap::new();
        for (at, c) in index.commits.iter().enumerate().rev() {
            let who = index.author_of(c);
            let next = seen.len() as u32;
            let row = *seen.entry(who).or_insert_with(|| {
                out.people.push(match who {
                    Some(id) => CommitPerson {
                        person: cx.person(index, id),
                        emails: if emails {
                            index
                                .authors
                                .addresses_of(id)
                                .into_iter()
                                .map(|(email, _)| email)
                                .collect()
                        } else {
                            Vec::new()
                        },
                    },
                    None => CommitPerson {
                        person: PersonRef {
                            id: u32::MAX,
                            name: "someone unknown".to_string(),
                            colour: None,
                            login: None,
                        },
                        emails: Vec::new(),
                    },
                });
                next
            });
            let changes = index.changes_of(c);
            let (mut added, mut removed) = (0u32, 0u32);
            let mut counted = changes.is_empty();
            for ch in changes {
                if let Some(l) = ch.lines() {
                    added = added.saturating_add(l.added);
                    removed = removed.saturating_add(l.removed);
                    counted = true;
                }
            }
            out.ids.push(c.id.to_string());
            out.times.push(c.time + i64::from(c.author_delta));
            out.landed.push(c.time);
            out.offsets.push(c.offset_minutes);
            out.person.push(row);
            out.subjects.push(index.subject_of(c).to_string());
            out.kind.push(
                commitscape_core::CommitKind::EVERY
                    .iter()
                    .position(|k| *k == c.kind)
                    .unwrap_or(0) as u8,
            );
            out.scope.push(
                commitscape_core::scope_of(index.subject_of(c)).map(|scope| {
                    let next = out.scopes.len() as u32;
                    *scoped.entry(scope.clone()).or_insert_with(|| {
                        out.scopes.push(scope);
                        next
                    })
                }),
            );
            out.merge.push(c.is_merge());
            out.mainline.push(on.holds(at));
            out.files.push(c.changes_len);
            out.added
                .push((cx.lines_counted && counted).then_some(added));
            out.removed
                .push((cx.lines_counted && counted).then_some(removed));
        }
        out
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Surviving {
    pub head: String,
    pub people: Vec<SurvivingPerson>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SurvivingPerson {
    pub id: u32,
    pub name: Option<String>,
    pub status: SurvivingStatus,
    pub surviving: Option<u64>,
    pub added: Option<u64>,
    pub files: u32,
    pub oldest: Option<i64>,
    pub years: Option<Vec<(i64, u64)>>,
    pub seconds: f64,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SurvivingStatus {
    Counted,
    OverBudget,
    UnknownPerson,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Stats {
    pub commits: u64,
    pub people: u32,
    pub bus_factor: Option<u32>,
    pub maintainers: u32,
    pub commits_30d: u32,
    pub people_30d: u32,
    pub code_lines: u64,
    pub untouched_5y: u64,
}

impl Stats {
    /// The headline numbers of a Report at its anchor, counted over the Mainline when `mainline` knows one.
    pub fn of(
        index: &Index,
        mainline: &[u8],
        anchor: i64,
        options: commitscape_metrics::Options,
        releases: &[(String, i64)],
    ) -> Stats {
        let all = Analysis::on(
            index,
            mainline,
            commitscape_metrics::Window::all(anchor),
            options,
        );
        let totals = all.totals();
        let health = all.health(releases, None);
        let month = all.over(Span::Month.window(anchor));
        let people_30d = month.activity().1;
        let cutoff = anchor - 5 * 365 * DAY;
        let untouched_5y = index
            .head
            .iter()
            .filter(|h| h.class.is_code())
            .filter(|h| {
                all.history_of(h.file)
                    .is_some_and(|f| f.last_touched < cutoff)
            })
            .map(|h| u64::from(h.loc))
            .sum();
        Stats {
            commits: totals.commits - totals.merges,
            people: totals.people as u32,
            bus_factor: health.bus_factor,
            maintainers: health.maintainers.len() as u32,
            commits_30d: month.commit_count(),
            people_30d,
            code_lines: totals.code_lines,
            untouched_5y,
        }
    }
}

#[cfg(test)]
mod types {

    use ts_rs::{Config, TS};

    use super::*;

    fn generated() -> String {
        let cfg = Config::new().with_large_int("number");
        let mut out = String::from(
            "// Generated from crates/commitscape-report/src/api.rs by its tests. Do not edit.\n",
        );
        for decl in [
            Meta::decl(&cfg),
            PersonRef::decl(&cfg),
            Overview::decl(&cfg),
            Before::decl(&cfg),
            crate::story::MonthPoint::decl(&cfg),
            crate::story::WeekPoint::decl(&cfg),
            crate::story::OffsetCount::decl(&cfg),
            crate::story::Apart::decl(&cfg),
            crate::story::RoleCount::decl(&cfg),
            crate::story::Habit::decl(&cfg),
            Totals::decl(&cfg),
            Language::decl(&cfg),
            PersonCommits::decl(&cfg),
            TimelineMoment::decl(&cfg),
            Fact::decl(&cfg),
            QuarterLines::decl(&cfg),
            Activity::decl(&cfg),
            Release::decl(&cfg),
            KindCount::decl(&cfg),
            Classified::decl(&cfg),
            ScopeCount::decl(&cfg),
            People::decl(&cfg),
            Suspects::decl(&cfg),
            WindowBasis::decl(&cfg),
            crate::presence::Presence::decl(&cfg),
            PersonRow::decl(&cfg),
            Person::decl(&cfg),
            Address::decl(&cfg),
            PathCount::decl(&cfg),
            Area::decl(&cfg),
            crate::lists::ListPage::decl(&cfg),
            MapLevel::decl(&cfg),
            MapBlock::decl(&cfg),
            File::decl(&cfg),
            FileOwner::decl(&cfg),
            SizePoint::decl(&cfg),
            Coupled::decl(&cfg),
            CommitLine::decl(&cfg),
            CommitList::decl(&cfg),
            CommitPerson::decl(&cfg),
            Stats::decl(&cfg),
            Surviving::decl(&cfg),
            SurvivingPerson::decl(&cfg),
            SurvivingStatus::decl(&cfg),
            crate::sections::vitals::Vitals::decl(&cfg),
            crate::sections::vitals::VitalsStatus::decl(&cfg),
            crate::sections::vitals::ReleaseRhythm::decl(&cfg),
            crate::sections::vitals::ActivityTrend::decl(&cfg),
            crate::sections::vitals::MonthCount::decl(&cfg),
            crate::sections::affiliation::Affiliation::decl(&cfg),
            crate::sections::affiliation::DomainShare::decl(&cfg),
            crate::sections::responses::Responses::decl(&cfg),
            crate::sections::responses::IssueResponses::decl(&cfg),
            crate::sections::responses::PullResponses::decl(&cfg),
            crate::sections::signals::Signals::decl(&cfg),
            crate::sections::signals::SignalPart::decl(&cfg),
            crate::sections::signals::SignalMissing::decl(&cfg),
            crate::sections::signals::Scorecard::decl(&cfg),
            crate::sections::signals::ScoreCheck::decl(&cfg),
            crate::sections::signals::CommunityStandards::decl(&cfg),
            crate::sections::signals::StandardFile::decl(&cfg),
            crate::sections::signals::PackageDependents::decl(&cfg),
            crate::sections::signals::GrowthLine::decl(&cfg),
            crate::sections::signals::CountPoint::decl(&cfg),
            crate::sections::deps::Dependencies::decl(&cfg),
            crate::sections::deps::Dependency::decl(&cfg),
            crate::sections::deps::DepsGitHub::decl(&cfg),
            crate::sections::deps::DepStatus::decl(&cfg),
            crate::sections::deps::DepPriority::decl(&cfg),
            crate::sections::deps::DepReason::decl(&cfg),
            crate::sections::deps::BehindLevel::decl(&cfg),
            crate::sections::deps::Severity::decl(&cfg),
            crate::sections::deps::Behind::decl(&cfg),
            crate::sections::deps::Vuln::decl(&cfg),
            crate::sections::deps::DepGit::decl(&cfg),
            crate::sections::deps::Bumper::decl(&cfg),
            crate::sections::deps::DepCount::decl(&cfg),
            crate::sections::deps::DepTally::decl(&cfg),
            crate::sections::deps::AgeBucket::decl(&cfg),
            crate::sections::deps::DepsSummary::decl(&cfg),
            crate::sections::deps::DepsHistory::decl(&cfg),
            crate::sections::deps::DepQuarter::decl(&cfg),
            crate::sections::deps::DepMonth::decl(&cfg),
            crate::sections::risk::Risk::decl(&cfg),
            crate::sections::risk::Hotspot::decl(&cfg),
            crate::sections::risk::CoupledRow::decl(&cfg),
            crate::sections::risk::Strength::decl(&cfg),
            crate::sections::risk::RiskBasis::decl(&cfg),
            crate::sections::risk::HotspotBasis::decl(&cfg),
            crate::sections::risk::CouplingBasis::decl(&cfg),
            crate::sections::risk::OwnersBasis::decl(&cfg),
            crate::sections::risk::OwnerShare::decl(&cfg),
            crate::sections::risk::DepartedFolder::decl(&cfg),
            crate::sections::risk::Island::decl(&cfg),
            crate::sections::risk::FolderOwners::decl(&cfg),
            crate::sections::risk::HeldArea::decl(&cfg),
            crate::sections::risk::Rank::decl(&cfg),
            crate::sections::risk::Periods::decl(&cfg),
            crate::sections::risk::CouplingKind::decl(&cfg),
            crate::sections::risk::CoupledGroup::decl(&cfg),
            crate::sections::risk::CoupledFile::decl(&cfg),
            crate::sections::risk::RiskSummary::decl(&cfg),
            crate::sections::risk::Concentration::decl(&cfg),
            crate::sections::risk::Knowledge::decl(&cfg),
            crate::sections::risk::RiskPerson::decl(&cfg),
            crate::sections::risk::RiskPeople::decl(&cfg),
            crate::sections::risk::components::FolderCoupledRow::decl(&cfg),
            crate::sections::risk::trend::PairTrend::decl(&cfg),
            crate::sections::risk::trend::PairDirection::decl(&cfg),
            crate::sections::risk::person::LeftFolder::decl(&cfg),
            crate::sections::risk::person::LeftFile::decl(&cfg),
            crate::sections::risk::person::PersonFolder::decl(&cfg),
            crate::sections::risk::person::PersonHotspot::decl(&cfg),
            crate::sections::risk::person::OnlyFile::decl(&cfg),
            crate::sections::risk::person::PersonKnowledge::decl(&cfg),
            crate::sections::risk::RiskTrend::decl(&cfg),
            crate::sections::risk::trend::TrendBasis::decl(&cfg),
            crate::sections::risk::trend::TrendPoint::decl(&cfg),
            crate::sections::files::FileTable::decl(&cfg),
            crate::sections::files::FilesBasis::decl(&cfg),
            crate::sections::files::FileRow::decl(&cfg),
            crate::sections::codeowners::CodeOwners::decl(&cfg),
            crate::sections::codeowners::OwnerRule::decl(&cfg),
            crate::sections::codeowners::CodeOwnersBasis::decl(&cfg),
            crate::sections::releases::Releases::decl(&cfg),
            crate::sections::releases::ReleaseRow::decl(&cfg),
            crate::sections::releases::FamilyCount::decl(&cfg),
            crate::sections::releases::Unreleased::decl(&cfg),
            crate::sections::releases::Channel::decl(&cfg),
            crate::sections::releases::Step::decl(&cfg),
            crate::sections::releases::RangeBy::decl(&cfg),
            crate::sections::releases::ReleaseReport::decl(&cfg),
            crate::sections::releases::ReleasePerson::decl(&cfg),
            crate::sections::releases::ReleaseArea::decl(&cfg),
            crate::sections::releases::NotesBy::decl(&cfg),
            crate::sections::releases::ReleaseSummary::decl(&cfg),
            crate::sections::releases::YearEvents::decl(&cfg),
            crate::sections::releases::WaitSpread::decl(&cfg),
            crate::sections::releases::BuildDay::decl(&cfg),
            crate::sections::releases::RowArea::decl(&cfg),
            crate::sections::releases::NotePull::decl(&cfg),
            crate::sections::releases::Released::decl(&cfg),
            crate::sections::releases::ReleaseCommits::decl(&cfg),
            WorkedWith::decl(&cfg),
            crate::sections::releases::ReleaseCommit::decl(&cfg),
            crate::sections::releases::HeldIn::decl(&cfg),
            crate::sections::ground::Counted::decl(&cfg),
            crate::sections::ground::Knower::decl(&cfg),
            crate::sections::ground::RowMain::decl(&cfg),
            crate::sections::ground::LandFile::decl(&cfg),
            crate::sections::landscape::Landscape::decl(&cfg),
            crate::sections::landscape::Numbers::decl(&cfg),
            crate::sections::landscape::Hills::decl(&cfg),
            crate::sections::landscape::Hill::decl(&cfg),
            crate::sections::landscape::MoreHills::decl(&cfg),
            crate::sections::landscape::Passed::decl(&cfg),
            crate::sections::landscape::Busiest::decl(&cfg),
            crate::sections::landscape::River::decl(&cfg),
            crate::sections::landscape::Stream::decl(&cfg),
            crate::sections::landscape::OtherStreams::decl(&cfg),
            crate::sections::landscape::CommitBand::decl(&cfg),
            crate::sections::landscape::LedMonth::decl(&cfg),
            crate::sections::yours::Yours::decl(&cfg),
            crate::sections::yours::YoursFolder::decl(&cfg),
            crate::sections::yours::YoursMore::decl(&cfg),
            crate::sections::yours::YoursRelease::decl(&cfg),
            crate::sections::outline::Outline::decl(&cfg),
            crate::sections::outline::LanguageShare::decl(&cfg),
            crate::sections::outline::OutlineReleases::decl(&cfg),
            crate::sections::outline::LeftBehind::decl(&cfg),
            crate::sections::ages::AgesBy::decl(&cfg),
            crate::sections::ages::Ages::decl(&cfg),
            crate::sections::ages::FolderAge::decl(&cfg),
            crate::sections::ages::MoreAges::decl(&cfg),
            crate::sections::crowd::Crowd::decl(&cfg),
            crate::sections::crowd::Life::decl(&cfg),
            crate::sections::crowd::ByState::decl(&cfg),
            crate::sections::crowd::CrowdRest::decl(&cfg),
            crate::sections::crowd::YearOfPeople::decl(&cfg),
            crate::sections::crowd::Cohort::decl(&cfg),
            crate::sections::crowd::PeopleBand::decl(&cfg),
            crate::sections::crowd::Lives::decl(&cfg),
            crate::sections::falls::Falls::decl(&cfg),
            crate::sections::falls::FallFolder::decl(&cfg),
            crate::sections::falls::Fall::decl(&cfg),
            crate::sections::falls::Part::decl(&cfg),
            crate::sections::falls::LostFile::decl(&cfg),
            crate::sections::falls::NextMost::decl(&cfg),
            crate::sections::falls::PersonParts::decl(&cfg),
            crate::sections::falls::Lately::decl(&cfg),
            crate::sections::falls::PartLand::decl(&cfg),
            crate::sections::days::Days::decl(&cfg),
            crate::sections::days::LargestDay::decl(&cfg),
            crate::sections::days::MainCommit::decl(&cfg),
            crate::sections::days::PersonMark::decl(&cfg),
            crate::sections::days::KindMonth::decl(&cfg),
            crate::sections::waiting::WaitingDays::decl(&cfg),
            crate::sections::waiting::Shipped::decl(&cfg),
            crate::sections::folders::Folders::decl(&cfg),
            crate::sections::folders::FolderRow::decl(&cfg),
            crate::sections::folders::InnerFolder::decl(&cfg),
            crate::sections::folders::FolderFacts::decl(&cfg),
            crate::sections::folders::FolderHolder::decl(&cfg),
            crate::sections::folders::FileLine::decl(&cfg),
            crate::sections::facts::FileFacts::decl(&cfg),
            crate::sections::facts::FileMoment::decl(&cfg),
            crate::sections::facts::FileReleased::decl(&cfg),
            crate::sections::facts::CommitFacts::decl(&cfg),
            crate::sections::facts::CommitTest::decl(&cfg),
            crate::sections::facts::CommitFileFact::decl(&cfg),
            crate::sections::facts::LaterCommit::decl(&cfg),
            crate::sections::signs::Signs::decl(&cfg),
            crate::sections::signs::SignPoint::decl(&cfg),
            crate::sections::land::Land::decl(&cfg),
            crate::sections::land::LandRest::decl(&cfg),
            crate::sections::companion::Companion::decl(&cfg),
            crate::sections::companion::Missing::decl(&cfg),
            crate::sections::companion::IslandTouched::decl(&cfg),
            crate::sections::companion::GoneTouched::decl(&cfg),
            crate::sections::companion::TestHabit::decl(&cfg),
            crate::sections::owners_file::OwnersFile::decl(&cfg),
            crate::sections::owners_file::OwnersCompared::decl(&cfg),
            crate::sections::owners_file::NamedOwner::decl(&cfg),
            crate::sections::owners_file::FolderDisagrees::decl(&cfg),
            crate::sections::org::Org::decl(&cfg),
            crate::sections::org::OrgRow::decl(&cfg),
            crate::over_time::LinesOverTime::decl(&cfg),
            crate::over_time::LinesPeriod::decl(&cfg),
            crate::over_time::QuarterPeople::decl(&cfg),
            crate::over_time::PeopleFlow::decl(&cfg),
            crate::over_time::FlowMonth::decl(&cfg),
            crate::over_time::Tenure::decl(&cfg),
            crate::over_time::TenureBucket::decl(&cfg),
            crate::over_time::BusFactorSet::decl(&cfg),
            crate::over_time::FirstTimer::decl(&cfg),
            crate::over_time::ActivityOverTime::decl(&cfg),
            crate::over_time::ActivityPeriod::decl(&cfg),
            crate::over_time::CommitSizes::decl(&cfg),
            crate::over_time::SizeRange::decl(&cfg),
        ] {
            out.push_str("\nexport ");
            out.push_str(&decl);
            out.push('\n');
        }
        out
    }

    #[test]
    fn the_web_apps_types_match_the_api() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/data/src/types.ts");
        let now = generated();
        if std::env::var_os("COMMITSCAPE_UPDATE_TYPES").is_some() {
            let _ = std::fs::create_dir_all(path.parent().unwrap_or(&path));
            let _ = std::fs::write(&path, &now);
            return;
        }
        let written = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            written == now,
            "packages/data/src/types.ts is out of date: run COMMITSCAPE_UPDATE_TYPES=1 cargo test -p commitscape-report"
        );
    }
}
