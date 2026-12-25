# The walk reads git's packs in place

The history walk reads commits and trees from the pack files itself, and what a commit changed from the deltas a pack already holds. `gix` still opens the repository, finds the refs, and reads every object that is not in a pack.

## Status

accepted. Refines ADR-0001: `gix` remains the only git implementation, and its types stay in the one crate. Keeps the walk's rules in ADR-0004, ADR-0007 and ADR-0008.

## Context

A cold Index of `rust-lang/rust` took 25 seconds on four cores, and 23 of them went to the walk. Its workers spent 76 of their 83 CPU seconds reading trees: 4.8 million reads of the 2.1 million trees there are. An object store answers for one object at a time, so it followed the same delta chains again and again, made every version of a folder whole, and the walk then parsed two of them to find the one line that differs.

A pack already says that. Git keeps most versions of a folder as a delta of another version, in Linux of 48 bytes at the median, and a commit nearly always compares two versions that are one or two deltas apart.

## Decision

- **Commits are read in the order they lie.** Git writes a pack's commits first and in one run. When the walk meets one that was not read, it reads on from there on every core, more each time.
- **One folder is held for each delta family, and moved.** The deltas between two versions say which bytes changed, and so which names. A folder is neither made whole nor read through for each commit.
- **Commits are taken line by line, not by date**, so neighbours need the same few folders. The commits are handed over in the walk's order all the same.
- **What the reader does not cover goes to `gix`**: loose objects, repositories with replaced objects, and trees that are not as git writes them.
- **The walk passes on what it saw**: the parents of each commit, which are the commit graph, and the commits it stopped at, which are the cached tips that still lead there.

## Consequences

- The reader has to know the pack format. It is tested against `gix` on made-up histories packed in every way git packs them, and `cargo xtask verify-walk` still compares the walk with git.
- The commits of a history are held in memory while it is read for the first time, about 500 bytes for each. A first reading of Linux takes about a gigabyte.
- `sirocco` inflates the objects, through `gix`'s own feature for it, as every object's size is known before it is read.
