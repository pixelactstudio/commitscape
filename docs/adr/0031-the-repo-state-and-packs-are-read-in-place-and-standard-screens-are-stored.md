# The Repo State and packs are read in place, and standard screens are stored

What a Build or the engine service reads from disk stays on disk: the Index's long columns, the commit graph, the Ownership of lines and a pack's columns are mapped and read in place rather than decoded onto the heap, and a cold Build lays its history out in files as it goes. Each pack's standard screens are worked out once and stored beside it.

## Status

accepted (2026-10-27). Amends ADR-0030, whose Repo State was decoded whole ("to be mapped in place"). Amends ADR-0028: packs are of format 3 and the engine service unpacks each once on its volume; the screens of the Windows all, 1y and 90d no longer come from the engine service. Amended by ADR-0036 (2026-12-25): a cold Build holds the history it reads in memory and no longer goes through files, so it takes more than the target below: 550 MB for `rust-lang/rust` and 1.1 GB for linux on four threads.

## Context

The owner's target is a Build and an engine service that fit in about 250 MB, ideally 100 to 150 MB, on a two-core server. Measured on linux at the start of this work: a warm Build 600 to 885 MB of anonymous memory, a cold one 1.1 GB, everyone's Surviving Lines 1.6 GB, and the engine service 338 MB for one pack (580 MB while decoding it). The heap held what the files already held: the Index decoded whole, every git handle and thread with 50 to 190 MB of object and delta caches, the previous Ownership decoded beside the one being built, and every history walk's list of all commits.

## Decision

- **The Index's columns are kept beside the cache, laid out to be mapped.** Each cache generation has a column file (commits, changes, subjects, settled line marks) mapped copy-on-write by one small crate, the only code that maps memory or reads and writes files at an offset. On Windows, which neither renames nor deletes a file while a view of it is mapped, that crate reads each stretch into memory instead, so the CLI works there as everywhere, with more memory. A warm Build maps it; a Build with new commits streams the old file and the new commits into the next one; the line pass counts only commits not settled and writes them back; a change in which files are left out masks only those files again. The file reads as absent until a save is on disk.
- **A cold Build goes through files.** The walk reads 32,768 commits at a time; the Index builder appends what it gathers to files in the cache folder and lays the columns out into files it maps; the cache's blocks are encoded one at a time as they are written.
- **The Ownership of lines is a file read in place,** commits sorted by id, files by path, each file's owners as varint runs; a new one is written file by file to disk and laid out at the end. Carried-over files copy their runs. A blame walk holds 16 MB of head text, and its rename detection asks git for a deleted file's size before reading it and keeps only the spans of those it reads.
- **git's caches are small:** 1 to 8 MB per handle and thread. Speed is the same within noise, except a cold walk of linux (10% more wall time, the same CPU).
- **The C allocator gives memory back:** the CLI and the engine service have glibc map every block of 1 MB or more on its own and trim its heap past 1 MB, and the blame walk hands its freed memory back when it ends. glibc otherwise keeps raising the size it maps blocks at and keeps hundreds of MB a long run no longer uses. musl builds are left as they are.
- **Packs are of format 3:** the bincode of everything but the long columns, then each column as zlib of its fixed records, compressed in R2 (3% larger than format 2). The engine service unpacks a pack once, streaming, into a page-aligned file on its volume and maps it; format 2 packs are still decoded. When it starts, the engine service writes `engine/formats.json` to R2 with the formats it reads and its version, since in production the Builder cannot reach it. The Builder writes the newest format the engine service reads: `PACK_FORMAT` overrides, then the health answer where `ENGINE_URL` reaches it, then that file, else format 3.
- **The Atlas is made in Rust from the pack.** `commitscape atlas` encodes the Universe's Atlas column by column from a pack read in place and packs it with brotli; a test checks it is byte for byte what the Site's TypeScript encoder makes from the same rows. The Builder no longer writes `universe.jsonl` or runs Node for it.
- **Standard screens are stored beside the pack.** Before publishing a full pack, the Builder runs `commitscape screens` in a process of its own under the memory gate and stores the stats and the overview, activity, people and top of the map of all, 1y and 90d as one gzipped object beside the pack (`<pack>.screens`). The engine service fetches it with the pack, keeps it on its volume and answers those questions from it; the Site asks the engine service for every screen, so a stored screen costs no R2 read from the Site and its ETag is the pack's. A test checks every stored screen is the engine's own answer.

## Considered

- **Uncompressed columns in R2,** so the engine service maps what it downloads: linux's pack would grow from 103 MB to about 400 MB, four times the storage and transfer on a free tier, for a download that happens once per pack.
- **Working the screens out inside `build`:** one Window's shared answers cost about 170 MB on linux, which would have doubled the warm Build. A process of its own keeps each under its own budget.
- **Rollups per person and month,** so 1y and 90d slide by subtracting months: with the screens stored once per head, a page view no longer works anything out; rollups would make that once-per-head step cheaper and are left for later.

## Consequences

- linux, two threads, anonymous memory at the peak: warm Build 94 MB, a Build 17,127 commits on 170 MB, cold without lines 248 MB, everyone's Surviving Lines from nothing 198 MB in 17 minutes (was 1.6 GB in about an hour), 17,127 commits on 199 MB, at the same head 148 MB; the engine service 80 MB after its first answer and 192 MB after the standard screens; react under 160 MB for everything.
- The first Build of each repository after the upgrade writes its column file once (linux 13 s, 498 MB).
- The engine service's volume holds packs unpacked, about 2.6 times their R2 size; `PACK_DISK_GB` counts them so.
- A pack published before this release has no stored screens; the engine service works them out until the repository's next Build.
- Kept only in the first release after 0.4.0, the one this decision ships in, so its deploy and the one `node builder.mjs rebuild` after it work. Each is removed in the release after that one, with step 3.2:
  - Packs of format 2: reading them (`MAGIC_2` in `crates/commitscape-report/src/pack.rs`) and writing them for an older engine service (`write_pack_2`, `build --pack-format`, the Builder's `PACK_FORMAT` and format 2 in `apps/builder/src/formats.ts`). The engine service's `pack_formats` and `engine/formats.json` stay.
  - Reports stored in R2 before Stored Indexes had packs: the stored-Report answers in `apps/site/src/server/repos.ts` and `answers.ts`, and `packages/server/src/reports.ts`.
  - Caches in a clone's folder, where older Builders kept them (`cacheFor` in `apps/builder/src/disk.ts`), and the folders older Builders left in the work folder (`LEGACY` in `sweep`).
  - Export marks without a cache generation (`Mark::parse` taking four parts). Such a mark already makes a full export, so removing it changes only the parse.
  - The per-file arrays of `index_commits` (`files`, `changes`, `added`, `removed`), which the Site no longer writes. Step 3.2 drops them.
- Nothing the Builder runs on linux goes above 256 MB of anonymous memory: the Atlas takes 98 MB and 2.9 s (it was 635 MB in Node, from 170 MB of rows `build` wrote). The Site never makes an Atlas (it took 1.16 GB on linux): a pack without one, after a failed attempt or from an earlier release, gets one from the Builder's `atlases` queue, and the engine service no longer answers the rows it was made from (about 450 MB on linux).
