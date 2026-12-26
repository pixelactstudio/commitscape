# Every answer reads Facts worked out once beside the Index

What most answers read of a history (who made each commit and on which day, which commits touched a file or a folder, what a path says) is worked out once for an Index, the first time an answer needs it, and shared by every answer after it. A Window is then a stretch of commits, and an answer costs what it shows rather than what the history holds.

## Status

accepted (2026-12-25). Builds on ADR-0028 (the engine service answers from packs) and ADR-0031 (packs are read in place), and changes the figures ADR-0031 gives for the memory of the engine service and of the standard screens.

## Context

Every answer went through all commits and changes of its Window, and most of them several more times through the whole history: for the Report clock, the totals, who holds which folder, when each file was first and last changed. Each pass was its own, mostly on one thread, with a map from ids or from text built on the way, and nothing one answer worked out was there for the next. The overview of the whole history took 64 ms on react, 445 ms on rust and 2.5 s on linux, and with four cores at work the engine service worked out the risk map of a year not asked for before 1 to 3.5 times a second on linux.

## Decision

- **Facts are columns and lists beside the Index**, kept on it and gone with it. Columns hold a number for each commit people made (who, which day on the Report clock, which Commit Kind and Roles, running totals of its lines) or for each path (its Role, class and language, whether metrics count it). Lists hold, for each file, each folder and each person, the commits that touched it, in order; and for each commit its ranked files in the order of their paths. Folders are a numbered tree, and paths have a number for their place in the order of text, so an answer compares numbers and not text.
- **Each part is made the first time an answer needs it**, on every core, so an answer pays only for what it reads.
- **After a pack's first question the engine service makes the rest**, one part at a time, starting only once nothing is being asked (`Work::run_ahead`), on one thread of its own that gives way to every other (`commitscape_map::give_way`) and holding no permit. Each part is made before it is put where it is kept (`Facts::make_aside`), so nobody ever waits for one made ahead: a question that needs it meanwhile makes its own. On a pool of one permit nothing is made ahead.
- **A Window is a span of positions.** Commits are kept by time, so any two moments are two binary searches. What adds up over a span is a subtraction of running totals or a cut of a list by binary search. What does not (how many different people, pairs of files, the Bus Factor) is counted over the commits of the lists it needs.
- **What several answers read of one span is kept for the last eight spans**, by the positions and not by the dates: two Windows that hold the same commits share it.
- **What is kept beside the Index depends only on the Index, its Mainline and the size of a Bulk Commit.** Any other option that changes a result is part of what it is kept under. What also depends on a pack's tags (its releases, the first of them each commit is in, what waits for one, each person's first landing) is kept with the pack.
- **An answer is written straight to its bytes**, and its lists are cut to the page asked for before their rows are made. The JSON is what it was; the order of the fields in an object may differ. Another page of the same list is worked out again, which costs less than keeping and reading back the whole answer.
- **Nothing that other threads wait for starts work on the shared pool.** A part that is made under a lock splits its work over threads of its own (`spread`): a thread of the pool that waits for its pieces may take up another answer, which would wait for the same lock for ever.
- **The engine service counts Facts in a pack's memory when it opens it** (`Facts::room`), as if every answer had been asked, so `PACK_MEMORY_MB` holds whatever is asked later.
- **The standard screens are worked out side by side** over one Index and its Facts, and written in the order they always were.

## Considered

- **Sums for each file and folder by day or month, or a tree of them.** Any span would be a few additions, but there would be a row for each file and each period. A file's own list of commits, cut by binary search, costs what the file has and needs nothing beside it.
- **Writing the Facts into the pack.** The first answer would not wait for them, but the pack would grow by about what they take in memory, and each change to one would be a new pack format, to save less time than fetching and unpacking the pack takes.
- **Keeping whole answers for more Windows.** A reader can ask for any two dates.
- **Making the Facts when a pack is opened.** Most packs that are opened answer a stored screen and need none of them. They are made after the first question instead, so that the first answer waits for nothing; a pack whose one question was a stored screen then holds them without need, within the room already counted for it.

## Consequences

- On four cores, all of them take about 25 ms on react, 150 ms on rust and 510 ms on linux, spread over the first questions that need each. With every answer asked they hold 15 MB, 96 MB and 292 MB, what is kept of eight Windows included.
- A pack counts for more in `PACK_MEMORY_MB` than its own columns did: 24 MB for react, 144 MB for rust and 369 MB for linux.
- `commitscape screens` takes 276 MB at its peak on linux, for 1.9 s, where it took 247 MB for 17 s: ADR-0031's bound of 256 MB no longer holds for it, and the Builder's estimate of a run says so.
- A new answer starts from `Analysis` and the Facts. Something new that several answers read becomes a part of the Facts, or is kept beside them with `keep`, or with `for_span` when it is of a Window.
- Tests hold every part and what is counted from it against plain passes over made-up histories (`crates/commitscape-metrics/tests/`, `crates/commitscape-report/tests/windows.rs`, `apps/engine/tests/plain.rs`): merges, criss-cross and octopus merges, shallow and empty histories, and Windows that start or end between commits of the same second.
