use std::time::{Duration, Instant};

use commitscape_core::Oid;

use crate::source::RepoSource;
use crate::surviving::OwnError;

/// A repository that may lack old file contents, and what brings those it is asked for: the repository opened anew with them, or None when they cannot be had.
pub(crate) struct Contents<'r, S> {
    source: &'r S,
    brought: Option<S>,
    fetch: &'r mut dyn FnMut(&[Oid]) -> Option<S>,
    waited: Duration,
}

impl<'r, S: RepoSource> Contents<'r, S> {
    pub fn of(source: &'r S, fetch: &'r mut dyn FnMut(&[Oid]) -> Option<S>) -> Contents<'r, S> {
        Contents {
            source,
            brought: None,
            fetch,
            waited: Duration::ZERO,
        }
    }

    /// The repository with everything brought so far.
    pub fn now(&self) -> &S {
        self.brought.as_ref().unwrap_or(self.source)
    }

    /// Brings the contents of blobs it lacks. An error that names them when they cannot be had.
    pub fn bring(&mut self, mut lacks: Vec<Oid>) -> Result<(), OwnError<S::Error>> {
        lacks.sort_unstable();
        lacks.dedup();
        let begun = Instant::now();
        let some = Some(lacks.as_slice()).filter(|lacks| !lacks.is_empty());
        match some.and_then(|lacks| (self.fetch)(lacks)) {
            Some(brought) => {
                self.brought = Some(brought);
                self.waited += begun.elapsed();
                Ok(())
            }
            None => Err(OwnError::Missing(lacks)),
        }
    }

    /// A deadline put off by as long as bringing contents took.
    pub fn put_off(&self, until: Option<Instant>) -> Option<Instant> {
        until.and_then(|until| until.checked_add(self.waited))
    }
}
