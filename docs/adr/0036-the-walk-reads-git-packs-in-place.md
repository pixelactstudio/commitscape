# The walk reads git's packs in place

The history walk reads commits and trees from the pack files itself, and what a commit changed from the deltas a pack already holds. `gix` still opens the repository, finds the refs, and reads every object that is not in a pack.

## Status

accepted. Refines ADR-0001: `gix` remains the only git implementation, and its types stay in the one crate. Keeps the walk's rules in ADR-0004, ADR-0007 and ADR-0008. Amends ADR-0031: a cold Build no longer goes through files, it holds the history it reads in memory.

## Context

A cold Index of `rust-lang/rust` took 25 seconds on four cores, and 23 of them went to the walk. Its workers spent 76 of their 83 CPU seconds reading trees: 4.8 million reads of the 2.1 million trees there are. An object store answers for one object at a time, so it followed the same delta chains again and again, made every version of a folder whole, and the walk then parsed two of them to find the one line that differs.

A pack already says that. Git keeps most versions of a folder as a delta of another version, in Linux of 48 bytes at the median, and a commit nearly always compares two versions that are one or two deltas apart.

## Decision

- **Commits are read in the order they lie.** Git writes a pack's commits first and in one run. When the walk meets one that was not read, it reads on from there on every core, more each time.
- **A version of a folder is a list of blocks of lines.** A delta changes a line or two: the block they are in is copied and changed there, and the version shares all others with the one it was made from. So every version a thread made stays at hand for little, in one store that only grows until it is full, and two versions are compared only in the blocks they do not share.
- **One folder is told for many commits before the next.** Neighbouring commits hold nearly the same versions of a folder. Taken one after the other, they find what they need in the processor's caches.
- **Commits are taken line by line, not by date**, so neighbours are near in what they hold. They are handed over in the walk's order all the same.
- **Ids are looked up in a table that holds each beside its offset**, and many at a time, when a walk reads much of the pack: most of the time of finding a small object went to waiting for memory. The table takes 16 bytes an object, so an update makes none and searches the pack's own index. Ids are spread evenly, so it guesses from an id's value where it lies.
- **What the reader does not cover goes to `gix`**: loose objects, repositories with replaced objects, and trees that are not as git writes them.
- **The walk passes on what it saw**: the parents of each commit, which are the commit graph, and the commits it stopped at, which are the cached tips that still lead there.
- **The files at HEAD are measured while the commits are put together**, which one thread does in the walk's order.

### How a version of a folder is made

A thread keeps its versions in a store: one run of bytes that only grows, the blocks in it, and for each version which blocks it has. A block is whole lines, about two kilobytes of them, and starts at a multiple of 64 bytes, so that one word of a bit map beside it says where the lines of 64 bytes begin.

Going through a delta, a block that is copied whole is shared. A block in which only ids change is copied and gets the new ids in their places. Everything else is gathered and laid out into blocks anew, which also checks that its lines are whole, in order, and not there twice. A folder that fails any of this goes to `gix`.

A thread has two stores. When one is full it goes on in the other, emptied, and what it asks for again from the full one is taken over. The two hold 64 MB, less with more than four threads, so that all of them together stay within 256 MB, and 16 MB in an update, which reads too little to need more. For a long history the stores, the table of ids and the columns are in large pages, where the system has them: a thread reads here and there in many megabytes, and the first touch of each small page is a fault.

## Consequences

- The reader has to know the pack format. It is tested against `gix` on made-up histories packed in every way git packs them, and `cargo xtask verify-walk` still compares the walk with git.
- The commits of a history are held in memory while it is read for the first time, about 500 bytes for each. On four threads a first reading of Linux takes 1.1 GB, where it took 260 MB, and one of `rust-lang/rust` 550 MB.
- `sirocco` inflates the objects, through `gix`'s own feature for it, as every object's size is known before it is read.
