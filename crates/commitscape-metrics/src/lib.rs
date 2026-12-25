mod ages;
mod analysis;
mod code_map;
mod contributions;
mod coupling;
pub mod facts;
mod health;
mod languages;
mod mainline;
mod people;
mod pulse;
pub mod quick;
mod roles;
pub mod spread;
mod text;
mod timeline;
mod window;

pub use ages::{Age, AgeCount, QuarterAge, StaleFile, Staleness};
pub use analysis::{
    report_offset, Analysis, Churn, CommitCounts, LargeFile, Options, Totals, RANKING_LIMIT,
};
pub use code_map::{CodeMap, MapNode};
pub use contributions::{combine, Contribution, LinesChanged};
pub use coupling::{ChangesetSizes, CoupledPair, Coupling, Partner, Partners, SizeBucket};
pub use health::{
    release_events, typical_gap_days, Answers, Health, Maintainer, Releases, Trend, EVENT_SECONDS,
};
pub use languages::{language_of, Language, Languages};
pub use mainline::{Mainline, ON_MAINLINE};
pub use people::{
    Contributor, DirectoryOwnership, HeldAlone, Owner, Ownership, SuspectedDuplicate,
};
pub use pulse::{CommitsByPerson, KindCount, Pulse, Streak, Work, WorkCount};
pub use roles::{is_lockfile, looks_generated, role_of, skipped_files, Role};
pub use text::{compare_text, first_letters};
pub use timeline::Moment;
pub use window::{Span, Window};
