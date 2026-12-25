# A Build waits only for what its Report needs

What makes a Report slow to appear was mostly waiting: for another job to let go of the repository, for a second clone, for Postgres to merge rows it could have taken as they are, for a queue to be looked at. A Build now holds its repository alone, and everything that does not have to come before the Report comes beside it or after it.

## Status

accepted (2026-12-25, performance audit). Amends ADR-0026: the file versions are fetched once the blobless clone's bytes are in, not with it, and into that clone, the default branch's first. Amends ADR-0027: a new Stored Index is copied straight into its tables, over several connections, and has no GIN index on the files of a commit. Amends ADR-0030: Surviving Lines are counted on a copy of the Repo State. Amends ADR-0031: the Atlas and the screens are made while the rows load.

## Context

Measured in the audit of 2026-12-24 on four cores: 100 new commits of rust-lang/rust took 502 s to show, of which 19 s were work and the rest was waiting for a count of Surviving Lines that held the repository. A cold Build of facebook/react took 104 s to its first Report, 92 s of it cloning twice at once. Loading rust's 358,307 commits took 21 s, nearly all of it in the merge from staging tables and the GIN index. A job waited 0.9 to 1.8 s for the queue's next poll.

## Decision

- **Only a Build holds a repository while it works.** A count of Surviving Lines, a gather and a repack hold it only to take their own view and to put back what they made. A view of a clone is hard links to its objects, which git never writes to again, with a copy of its refs and its settings. A copy of the engine cache is a real copy, as the engine adds to some files in place. Each puts back all it wrote when no Build changed the cache since, and otherwise only what holds for any later Index, as it is named by commits, paths and file versions: the Ownership of lines, what the manifests declared and what the registries answered.
- **A newer Build does not stop a count.** The Ownership it finishes at the older head is what the next count goes on from; stopped, a repository with many pushes would never be counted. It runs at the lowest priority instead, and what it counted for a Report that was replaced is not recorded.
- **Memory is given in three lanes.** The first Report of a repository, then Builds, then runs no one waits for. A run never waits for one in a later lane, so runs together may take more than `ENGINE_MEMORY_MB` by what the later lanes hold.
- **One clone, then the other.** The blobless clone is made with no files checked out. The files at HEAD come from a shallow clone made beside it, whose packs are linked into it, and any it still lacks, as after a push in between, are fetched by id in one request. It is made where the lean clone is kept. A server that does not filter has sent every file version by then, so that clone becomes the full one and nothing more is fetched. A pack is linked in only when the clone holds the commits its refs name: a push that came between would leave it a commit whose history it lacks, which the next fetch takes for there.
- **Then the file versions, the default branch's first.** Once `git clone` says every object of the first is in, while git still works out its deltas, the history of the default branch and of every tag is fetched with its file versions at a lower priority into a repository of its own, whose packs are linked into the blobless clone: `git fetch` with the filter `blob:limit=1g`, which leaves nothing out but keeps git from walking all it received once more, as it does when a repository should be whole. The engine counts the lines from that one clone. The other branches' versions come in the same Build when the repository is under 50 MB, or by their ids when at most 1,000 commits are on them alone (rust-lang/rust has 18); otherwise the Report is published without them, and the quiet Build that follows at once asks only for what the first fetch left out and counts them. The count of Surviving Lines waits for it: it follows files moved in any commit, on other branches too. On facebook/react the other branches hold 40% of the commits and nearly 90% of the bytes. Until then those commits show no Lines Changed, and a release that holds any says how many of its commits are not counted; every other count of lines shown then reads the Mainline only. Once every line and its Surviving Lines are counted, the packs are deleted, as the full clone was.
- **What a first Build read is told by its clone.** `git ls-remote` is asked only when a Report or a clone might be unchanged; a new clone's own branches and tags give the same fingerprint, so a push that came after the clone is never taken for seen.
- **Logins are asked for while the engine walks the history.** The authors of what is new, as `git log` names them, are ready at once; the engine's own reading of signatures then finds most of them in the cache. GitHub takes about 0.2 s for a query that names one commit and a second for 25, so the commits are spread over up to 12 queries at once, 5 to 25 in each.
- **Rows go straight in.** A whole export is copied into the tables with `COPY`, a range of the file to a connection, the rows given their Stored Index, their folder and their sums on the way. They are committed as they come, under a Stored Index no Report reads; a load that fails deletes them, and the Builder deletes at its start what a Builder that died left. What is new is still appended in one transaction, and only rows that differ are written.
- **The rows a publish replaces are deleted after it,** not in its transaction.
- **Git data is read behind the engine.** On facebook/react its git processes made a warm Build's screens take 2.3 s instead of 0.6 s: in a blobless clone git fetched the file versions of each branch by itself, with a request and a new pack for each branch or more. They are now fetched in one request, at a lower priority than the engine, and on a Build with no quick phase after its Report. How far each branch is from the default branch is told in one walk for all of them, and a trial merge is made only for a branch whose files alone do not show it is still apart.
- **A job sent wakes its worker** through Postgres's `NOTIFY`; the poll stays for jobs with a start time and for a connection lost.

## Considered

- **Partitions, one for each Stored Index.** Dropping one is instant and `COPY` needs no merge, but questions over many repositories (search, a person's days) would plan over thousands of partitions and lock each, and attaching one scans the default partition.
- **Commit pages answered by the engine service only.** Eleven modules of the Site read the index tables with SQL.
- **Publishing before the rows are in.** The Report would show commit pages that do not have it yet. The load now takes a small part of a Build, so it was left out.
- **`core.fsync=none` for clones.** A power cut could leave a kept clone broken in a way only a failing Build would show.

## Consequences

- A count of Surviving Lines and a gather each need disk for a copy of the repository's engine cache while they run, and for the packs a Build or a repack replaces meanwhile.
- A cold Build's file versions are in later than when both clones started at once; its first Report comes sooner.
- A large repository with much on its other branches takes one more Build, a quiet one, and one more fetch.
- The two questions about which commits touched some of a branch's files read all of a repository's commits, as the question beside them always has.
