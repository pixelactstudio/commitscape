# Each page draws from one small stored answer, and the reader's part is asked beside it

A page of a Report draws what it opens with from one or two answers made for it, worked out once per head and stored beside the pack. What a reader opens afterwards (a folder, a file, a commit) is worked out when it is asked. The stored answers know no reader: what a person did themselves comes from one further answer that lies along the same periods and folders, for any person of the repository.

## Status

accepted (2026-12-23). Builds on ADR-0028 (the engine service answers from packs), ADR-0031 (standard screens are stored beside the pack) and ADR-0032 (Sections).

## Context

The landscape design draws a repository as time and land: commits a week for each folder, who made them, what waited for a release, how old the lines are, what falls if a person goes. Few of these numbers existed, and those that did were spread over the Overview, Activity, People, Risk and Releases answers, each made for a screen that lists rows. A page would have asked for five of them, waited for the slowest, and thrown most of what came away. Production is a machine with two cores, and linux and react are real users of it: no page view may walk a history of a million commits.

"Yours" is drawn on almost every page. A Build for each reader, or stored answers for each, is out of the question.

## Decision

- **A page has its own Sections, named for what they tell.** `/api/landscape`, `/api/crowd`, `/api/days`, `/api/waiting` and `/api/folders` are Window Sections; `/api/outline`, `/api/falls`, `/api/ages` and `/api/signs` are of the whole history. Each holds what its page needs at once and nothing it lists later: rows are cut to what is drawn (nine hills, five streams, 48 people), and what was left out is counted.
- **They are standard screens.** `commitscape screens` works them out for all, 1y and 90d and stores them with the others beside the pack, so opening a page reads kept bytes. Other Windows, and packs from before this, are answered by the engine service from the same code. Raising `BUILD_FORMAT` has every repository built again, and so stored, the next time it is asked for.
- **What is opened is worked out when asked:** `/api/folder`, `/api/file/facts`, `/api/commit/facts`, `/api/person/parts` and `/api/lives`. Each walks the commits once at most a few times and is kept by the engine service like any other answer.
- **The reader's part is its own answer.** `/api/yours?id=` gives one person's commits along the periods and under the folder paths of the stored answers, chosen by the same rules, so the interface lays it over them without matching anything. Answers worked out on demand take the same `id` and carry the part themselves. Any person can be asked for, so "yours" and "theirs" are one thing.
- **Findings are facts with a rule, never sentences.** An answer says that one folder passed another, in which month and for how many; `CONTEXT.md` says when that holds. When it does not, the field is empty and the answer holds a plainer fact that always can be said. The interface writes the words.
- **One rule for the folders of a repository** (Top folder) is used by every answer, so the hills, the age of the lines, the Files page and what falls name the same places.
- **The age of the lines is counted with who owns them.** The Builder's count of everyone's Surviving Lines already works out which commit wrote every line; it now also adds them up by year for each Top folder, and the Site gives that in place of the pack's own answer, which only knows when each file first appeared. Both say how they were measured and for which moment. It is kept in Postgres because it is ready minutes to hours after the pack, which never changes once it is published.

## The Site's part

What comes from GitHub and from the Site's own database follows the same thought.

- **A page is drawn from what is stored, and GitHub is asked beside it.** The Site's answers are of two kinds. One reads Postgres and the engine's kept answers only (the board of pull requests, every wait, who reviewed whom, a person's repositories by the day, projects, search) and a route may wait for it. The other asks GitHub with the signed-in person's own token (what waits on them, the checks of a pull request right now, a person's days the first time in a day) and no route waits for it: the page shows a skeleton, or the last answer kept, until it comes.
- **What changes on an open pull request without marking it updated is read again on every read.** Who is asked for a review and when, the review decision and the counts of checks are not in GitHub's order of updates, so the Builder asks for them of every open pull request, twenty at a time. GitHub's webhooks keep who is asked in step between two reads.
- **One answer for a comparison.** The Site puts two to four repositories together from the answers it already keeps, rather than the browser opening a Report for each.
- **A person's days come from GitHub, by repository, and are kept for a day.** Reading them from the Stored Indexes alone would show only the repositories commitscape has read. A range GitHub cannot list in one go is halved. When GitHub does not answer, the days are worked out from what is stored and the answer says so.
- **Access is decided once, where the list of repositories is made.** Home, the feed of what happened, the Monday page and its feed, and search all start from the same list of repositories the person can open, in which a private repository stands only while the GitHub App still lists it for them. None of them can count or find what is not in that list.
- **Private work is named only to those who could open it.** A person chooses that their private work is left out, counted or named. Named is checked against the reader's own access each time, and for everybody else the repository is only counted. Before this, choosing "named" showed the whole Profile, titles too, to anyone.
- **Done is a moment, not a state.** What a person marks done is kept as a key and a time. The item returns by itself when what asks for it is newer than the mark, so nothing has to be cleaned up when a pull request is merged or asked for again.

## Considered

- **One answer per page holding everything, the reader's part too.** Simplest for a page, but then nothing can be stored: each reader would have an answer of their own, worked out by a walk of the history.
- **Rows for every person and folder, for the interface to pick from.** The Atlas does this for the Terrain, where every file is drawn. For a page's opening it would send megabytes to draw a few hundred points.
- **Rollups by person, folder and week in Postgres.** They would answer any Window by adding up, but they hold for linux tens of millions of rows, must follow every rename and identity change, and would be a second place where each counting rule is written.
- **A new pack format with the ages of the lines.** Every Build would wait for the blame walk, which for a large repository takes longer than the Build itself.

## Consequences

- A new page starts with the question of what it draws at once; that becomes one Section with a type, a rule for each finding and an entry in `screens::standard`.
- Working out the stored answers takes longer once per head, on the Builder, under its memory gate: for linux, 1.5 million commits on two threads, 17 seconds in place of 9.5, and 232 MB in place of 194. The new answers of the opening Windows weigh between 1 and 46 KB gzipped there, against 230 KB for the People list of a year.
- A Shared Report holds the pages' answers for every Window, and for each Window's 30 busiest people their part and their parts of the code. Folders, files and commits opened from it show what the older Sections hold.
- A Shared Report or pack from before this lacks the new keys. The interface says so and draws the rest.
