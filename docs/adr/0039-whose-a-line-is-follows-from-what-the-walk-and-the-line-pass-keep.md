# Whose a line is follows from what the walk and the line pass keep

Who owns each line at a head, and who wrote the lines a pull request changes, is worked out from three things kept beside the Index: which version of each file every commit made (the Trail), where two versions differ (the kept hunks), and which files were renamed. No history is walked for it, and few files are read.

## Status

accepted (2026-12-25). Amends ADR-0012: the line pass keeps where versions differ, and compares them piece by piece. Amends ADR-0022 and ADR-0030: the Ownership of lines no longer comes from a blame walk. Builds on ADR-0036, whose walk writes the Trail and whose reader of git's packs reads the versions.

## Context

Everyone's Surviving Lines of `rust-lang/rust` took more than 20 minutes on four cores and Linux's did not end within an hour. `commitscape review` of 20 commits took 27 seconds on rust and 78 on Linux, on one core.

The work was done twice. The line pass compares nearly every two versions of a file that follow each other, counts the lines and forgets where they were. Blame then went through the same history again, file by file: it read trees to find each version, read both versions whole, and compared them once more.

The line pass itself read every version whole. Git keeps most of them as a few bytes of difference from another, and a chain of such differences was followed again for each version in it.

## Decision

- **The walk writes a Trail.** It reads the trees that say what a commit changed, so it notes for each path the version before and after, each by the first five bytes of its blob's id, and for a Merge Commit which parent it took a file or a whole folder from. Where two blobs begin with the same five bytes, the commit's tree is asked which one is meant.
- **The line pass keeps the hunks it finds**, one record a commit, in the order git lists the paths, as varints: a small change takes two bytes.
- **Versions are compared as pieces.** The pass takes all changes of a path together, and files with similar paths next to each other, so it reads most delta chains once, from their base on. It holds a version as a list of pieces of text it shares with the one it is a delta of, and compares only the lines between the first and the last difference. The outcome is that of `imara-diff` on the two whole files, which git's default algorithm is close to, and a test compares the two on made-up files.
- **First which version came from which, then whose lines.** One pass over the commits, parents first, tells what each commit holds; commits share what they hold alike, so a commit costs what it changed. A Merge Commit asks its parents in the order blame does. Then each file's lines go back from version to version through the hunks, on every core.
- **What was not kept is compared when a line gets there**: a Merge Commit's versions, and those of a Bulk Commit, through which lines pass when only whitespace changed. Renames are looked for as git does, once a commit, and kept.
- **What counting everyone came to is kept too** (the Standing), so asking again at the same head adds nothing up.
- **`review` follows only the files its lines may have come through**: those it changes, those they were renamed from, and every path that ever held the same contents. Where a Merge Commit changed a file one of its parents lacks, the two trees say which files went, and only the one it was made from is followed too. It works out whose the lines are beside its other numbers.
- **In a blobless clone a count fetches what it lacks**, and little else: it follows the lines as far as the versions there take them, has git fetch those needed next, and goes on from where it stopped. Those are all the versions on the way to one whose lines an earlier count knows, or those of eight comparisons where there is none near, and of eight times as many the next time. That comes to 1,300 to 5,100 versions for each hundred commits of rust, where naming every version in the past of the files that changed brought 15,000 to 35,000. A tree is asked for each version's whole id there, as the clone may lack it and hold another that begins the same. The Builder used to list every version of each changed file with `git log --all` first, 16 seconds on react, because blame read them. Where that comes to more than 50,000 versions the Builder counts from a full one instead: that happens once to each repository whose cache is from before this decision.
- **Blame stays the referee.** The walk ADR-0022 describes still counts one person when only they are asked for, and tests compare every line of made-up histories with it: merges, criss-cross merges, renames on both sides, files that come back, reformats, links, submodules.
- **In a shallow clone blame tells everyone's lines too**, and those `review` asks about. The Index takes the oldest commits of such a clone for first ones, and blame goes on to those of their parents the clone holds by another way.

### How two versions are compared

A thread takes the changes of some paths, finds the delta chains their versions are in, and goes through those trees from the whole object down, so that every version is made once, right after the one it is a delta of. A change is answered as soon as both its versions are there, and versions nothing asks for any more are let go of.

All versions lie in one text that only grows. A version is a list of pieces of it. A piece is whole lines, and of two in a row at least one is 256 bytes long, so that many small changes do not leave a version in single lines: what is around a change is written once more, at the end of the text, together with what the delta adds. A delta of so many short copies that its pieces would be shorter than that on average is written out flat instead.

Two versions are the same up to the first piece they do not share and from the last one on. The lines between their first and their last difference get numbers, the same line the same number, and a line of the text is hashed once, however many versions it is in. From there on the lines are what `imara-diff` compares too, and what it does with them is done the same way, since any other choice of hunks would give other counts:

- Lines the other side does not have at all changed. Lines that are there often, more than about the square root of how many lines there are, are left out too where three quarters of the lines around them are not on the other side. It looks at 100 lines up and down, and near the top of a file its window starts at the first line.
- Myers' algorithm tells the rest, from both ends at once. After 256 steps it takes a long run of equal lines for good enough, and after as many steps as the square root of the lines it takes the best place it has.
- A hunk that could as well be a few lines up or down goes next to a change of the other side when there is one, and otherwise where git's indentation rules put it. Those look at the lines around it, which are read only then.

How often a line is there is the one thing that needs every line between the two differences. It is counted only as far as it takes to call it often.

## Considered

- **Keeping the hunks of Merge Commits too.** Most lines never reach one, and the few seconds they cost go to whoever counts everyone first at a head, not to every Build.
- **Whole ids in the Trail.** They would take four times the room, and five bytes tell all but about ten of Linux's 3.3 million blobs apart.
- **Holding versions as the numbers of their lines,** the same line, the same number, so that two compare number by number. Less code, and as fast on rust, but a tenth slower on linux and a third slower on react, where many deltas touch most lines and every one of those has to be read.
- **Following every file forward, oldest commit first,** with the owners of each line at hand. It works out the owners of every version there ever was, and only those of the head's files are asked for.

## Consequences

- The Repo State holds three more files: the Trail, the kept hunks and the renames. Compressed they come to 4 MB for react, 28 MB for rust and 92 MB for Linux, beside Packs of 4, 33 and 117 MB. The Standing stays out of it.
- On four cores the lines of Linux are counted in about 25 seconds, and everyone's Surviving Lines take 17 the first time. A thread keeps the versions of whole delta chains at hand, so counting takes more memory the more threads there are: Linux's takes up to 780 MB on four and 710 on two, 410 of them for the Index and for what there is to compare.
- For a new head, the whole history is gone through once more to say which version came from which, 2.5 seconds for Linux, though only the files that changed are asked about.
- A cache from before this decision has none of these files. The first count walks the history once more for the Trail, and compares what the line pass counted without keeping.
- When a submodule takes a file's place, an Index brought up to date keeps the file among the head's until it is rebuilt. Its lines belong to whom they did before; blame gave them to the commit that put the submodule there when a merge had brought it in.
