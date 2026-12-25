# A repository read before is opened, not worked out again: a kept Report beside the cache, packs of chunks, and a Build that gives its last files again

Every command of the CLI read the cache and worked out the Mainline, the parents, the tags and the people's logins before it answered anything: 60 ms on react, 0.7 s on rust, 5.5 s on linux. A Build with nothing new wrote every file again, and the engine service unpacked a pack one column after another. Now what stands between the cache and an answer is kept laid out in a file and read in place, and packs are packed, unpacked and reused by the chunk.

## Status

accepted (2026-12-25). Amends ADR-0031: packs are of format 6 where it says 3, and the engine service still reads every format before. ADR-0032's Head Sections are worked out by the CLI only when asked for.

## Decision

- **The kept Report** is two files in `kept/` in a repository's cache folder: `report`, everything a Report is made from but its commits, changes and subjects, which stay in the cache's own column file, and `people`, the email addresses. Both are laid out to be mapped, readable by their owner only, and never leave the machine: the Builder's repo state skips `kept`, and a pack is made from the Index with its addresses blanked, as before.
- **It is used only while nothing it depends on has changed.** One number covers HEAD and the ref it names, git's own ref files as bytes (packed refs are hashed, not taken apart), where the history is cut short, the work tree's `.mailmap` and `.git-blame-ignore-revs`, the cache's generation, its accounts, the schema, the classifier and the program's version. The accounts a Build was given and the Bulk Commit size its lines were counted with are kept beside it and compared. When the Windows end is not part of it: that is asked with each answer.
- **A file is trusted when nothing wrote to it since it was sealed**: its header holds its length and the time it was last written to. Its records are then not looked at before they are used. A file that is not sealed, is cut short, belongs to another state or lies beside another state's `people` is ignored and written again. The bytes are on the disk before the header is written.
- **A command holds the cache's lock shared only while it opens the kept Report**, so commands run side by side and nothing waits for a command that is still working out or writing its answer. The files it opened stay readable after a Build replaces them. A command that kept the lock with its Report would wait for itself when it reads the cache again, as `share`, `deps` and `gather` do for the manifests' history. A Build with nothing new holds the lock until it has given the last files again. While a Build is at work, a command works from the cache as before.
- **Packs of format 6** cut every column into chunks of 1 MB, each split into byte planes and packed with deflate's fast level on every thread, with a hash of its records. The table is at the end and the part that holds the anchor is last. A new pack takes the chunks that did not change from the last one as they are; the last pack stays in `kept/`.
- **A Build with nothing new** gives the last Build's export files again as other names for the same files, writes the last pack again with its own anchor, and works out only what depends on the anchor: the stats and the Head Sections. It does so only when it was asked for the same, on the same start of the machine, and no commit is newer than either anchor.
- **The engine service keeps the standard screens as one indexed file** and reads the one asked for, rather than all of them into memory.

## Considered

- **Keeping answers instead of what they are made from.** Every answer depends on when its Window ends, and there are too many of them.
- **Naming the kept file by its state.** A file for each state would need a second rule for which to delete; one file whose header says its state needs none.
- **Checking a hash of the whole file before using it.** It reads every page of a file most of which an answer never touches.
- **zstd or lz4 for the chunks.** Both would be a new dependency in the engine service and the CLI; deflate over byte planes unpacks fast enough on every thread.

## Consequences

- A cache folder grows by the kept Report, the last pack and the last export's files. The last two share their storage with the Build's own output folder until that is deleted.
- Anything that changes what a Report is made from without changing one of the things above must change `PROGRAM` in `crates/commitscape/src/kept.rs`. A release does so by itself.
- An engine service of a release before this one reads format 5 at most. The Builder asks it, as before, and writes format 5 for it.
