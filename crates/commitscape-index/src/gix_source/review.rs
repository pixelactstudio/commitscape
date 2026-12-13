use commitscape_core::Oid;

use super::tree_diff::TreeDiffer;
use super::walk::tree_of_commit;
use super::{GixError, GixRepo};
use crate::source::RawChangeKind;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TreeChange {
    pub path: Vec<u8>,
    pub kind: RawChangeKind,
    pub before: Option<Oid>,
    pub after: Option<Oid>,
}

impl GixRepo {
    /// The commit a revision names, such as a branch, a tag or a commit id, peeled through tags.
    pub fn commit_of(&self, rev: &str) -> Result<Oid, GixError> {
        let id = git_ctx!(self.repo.rev_parse_single(rev), "finding a revision")?;
        let commit = git_ctx!(
            git_ctx!(id.object(), "reading a revision")?.peel_to_commit(),
            "peeling a revision to its commit"
        )?;
        Self::to_oid(commit.id.as_ref())
    }

    /// The time a commit was made, in unix seconds.
    pub fn commit_time(&self, commit: Oid) -> Result<i64, GixError> {
        let id = Self::to_gix(commit).ok_or(GixError::UnsupportedHash)?;
        let found = git_ctx!(self.repo.find_commit(id), "reading a commit")?;
        Ok(git_ctx!(found.time(), "reading a commit time")?.seconds)
    }

    /// The best common ancestor of two commits.
    pub fn merge_base(&self, one: Oid, two: Oid) -> Result<Oid, GixError> {
        let (Some(a), Some(b)) = (Self::to_gix(one), Self::to_gix(two)) else {
            return Err(GixError::UnsupportedHash);
        };
        let base =
            git_ctx!(self.repo.merge_base(a, b), "finding the merge base")?.ok_or_else(|| {
                GixError::Git {
                    context: "finding the merge base",
                    source: "the two commits share no history".into(),
                }
            })?;
        Self::to_oid(base.as_ref())
    }

    /// The commits `tip` reaches that `base` does not, as `git rev-list base..tip` lists them.
    pub fn commits_only_in(
        &self,
        tip: Oid,
        base: Oid,
    ) -> Result<std::collections::HashSet<Oid>, GixError> {
        let (Some(t), Some(b)) = (Self::to_gix(tip), Self::to_gix(base)) else {
            return Err(GixError::UnsupportedHash);
        };
        let walk = git_ctx!(
            self.repo.rev_walk([t]).with_hidden([b]).all(),
            "walking the commits a pull request adds"
        )?;
        let mut out = std::collections::HashSet::new();
        for info in walk {
            let info = git_ctx!(info, "walking the commits a pull request adds")?;
            out.insert(Self::to_oid(info.id.as_ref())?);
        }
        Ok(out)
    }

    /// Every file that differs between two commits' trees, with its blob on each side.
    pub fn changes_between(&self, from: Oid, to: Oid) -> Result<Vec<TreeChange>, GixError> {
        let (Some(f), Some(t)) = (Self::to_gix(from), Self::to_gix(to)) else {
            return Err(GixError::UnsupportedHash);
        };
        let (Some(from_tree), Some(to_tree)) = (
            tree_of_commit(&self.repo, f)?,
            tree_of_commit(&self.repo, t)?,
        ) else {
            return Ok(Vec::new());
        };
        let mut found = Vec::new();
        TreeDiffer::new(self.repo.object_hash())
            .diff(&self.repo.objects, to_tree, &[Some(from_tree)], &mut found)
            .map_err(|source| GixError::Git {
                context: "comparing two trees",
                source,
            })?;
        let mut out = Vec::with_capacity(found.len());
        for c in found {
            let blob = Self::to_oid(c.blob.as_ref())?;
            let before = c.before.map(|b| Self::to_oid(b.as_ref())).transpose()?;
            let (before, after) = match c.kind {
                RawChangeKind::Added => (None, Some(blob)),
                RawChangeKind::Modified => (before, Some(blob)),
                RawChangeKind::Deleted => (Some(blob), None),
            };
            out.push(TreeChange {
                path: c.path,
                kind: c.kind,
                before,
                after,
            });
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    /// Whether a file is at this path in a commit's tree.
    pub fn has_file(&self, commit: Oid, path: &[u8]) -> Result<bool, GixError> {
        let id = Self::to_gix(commit).ok_or(GixError::UnsupportedHash)?;
        let found = git_ctx!(self.repo.find_commit(id), "reading a commit")?;
        let tree = git_ctx!(found.tree(), "reading a commit's tree")?;
        let path = String::from_utf8_lossy(path);
        let entry = git_ctx!(
            tree.lookup_entry_by_path(path.as_ref()),
            "looking up a file"
        )?;
        Ok(entry.is_some_and(|e| e.mode().is_blob_or_symlink()))
    }
}
