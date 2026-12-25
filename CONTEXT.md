# commitscape

Repository analytics: what happened in a repository, who built it, where its code is fragile and who can deal with it. It reads git history, locally with the CLI or on the Site, and GitHub's API. Every number says what it counts, and none is a guess.

## Language

### What we measure

**Churn**:
The number of commits touching a file within the active Window. Merge Commits and Bulk Commits are excluded.
_Avoid_: activity, edits, changes, revisions.

**Change Coupling**:
The tendency of two files to appear in the same commit. Reported symmetrically as a Jaccard degree, and directionally as the probability that one changes given the other did. A pair counts when both files changed in at least the support's commits (5) together and its degree is at least 0.15; it is strong from 0.5, moderate from 0.3 and weak below. Lists show strong and moderate pairs unless weak ones are asked for (`strength=weak` or `all`). Each pair says whether its files are in different folders and its Coupling Kind; pairs across folders and pairs in one folder are listed apart. For one file, what it changes with is read from that file's own commits instead: each file in at least the support's commits with it and in at least 15% of them, as that share, so a busy file still has partners.
_Avoid_: logical coupling, dependency, correlation, co-change.

**Coupling Kind**:
What a coupled pair is: a test with the source it tests (one file has the Test Role, the other not, and the test's name, without its test words such as `-test`, `_spec`, `Test` or `test_` and everything after its first dot, is the source's name, or ends or starts with it when that is six letters or more), two files of one Coupling Group, or a pair.
_Avoid_: pair type.

**Coupling Group**:
At least three files in which every two have a Change Coupling degree of 0.8 or more: files that all change together, such as the forks of one config or a folder of fixtures. Found greedily from the file with the most such partners; a file is in one group at most. A group is one row (its deepest common folder, its files, how many commits touched all of them and how many touched any) and its pairs are left out of the pair lists.
_Avoid_: cluster, clique.

**Ownership**:
The distribution of commit counts by Author across a directory within the Window, counting commits that touched a file people wrote under that directory. Merge Commits and Bulk Commits are excluded. Commit-weighted, never line-weighted — a distinction the tool states rather than hides.
_Avoid_: authorship, contribution, blame.

**Bus Factor**:
The smallest number of Authors who together hold more than 80% of a directory's Ownership. A directory where one Author holds more than 80% of commits has a Bus Factor of 1; one split 60/30/10 has a Bus Factor of 2.
_Avoid_: truck factor, key person risk.

**Maintainer**:
Someone who made at least three commits in the last 90 days: who keeps a project going now. Not a role anyone was given.
_Avoid_: owner, core team, admin.

**Active** (of a person):
An Author Identity with a non-Merge Commit on the Mainline in the 180 days up to the anchor. Bots are never ranked, or listed as owners, reviewers or contributors. Maintainers, CODEOWNERS owners, Knowledge Islands and `review`'s reviewers are Active people.
_Avoid_: current, recent, still around.

**Quiet** (of a person):
An Author Identity whose last non-Merge Commit on the Mainline is 180 to 365 days before the anchor: not Active, but not Gone. Code mostly theirs is a warning beside code whose owners left, not part of it. Not to be confused with a repository's Quiet status in Vitals.

**Gone** (of a person):
An Author Identity with no non-Merge Commit on the Mainline in the 365 days up to the anchor. Code whose owners left counts Gone people's share. Every owner row (Risk's owners, People rows, a Person, a Release's people) says Active, Quiet or Gone with the date of the last commit.
_Avoid_: left, departed (for the person; "owners left" names the folder list).

**Presence**:
Which of Active, Quiet or Gone a person is at a moment: the anchor for Vitals, Risk's owners and CODEOWNERS, the end of the Window for People, a Person and a Release's people. Measured from their last non-Merge Commit on the Mainline; Bots have none.
_Avoid_: status (a repository's), activity.

**Joined, came back, went quiet** (People over time):
A person joins with their first non-Merge Commit on the Mainline, goes quiet when 180 days pass after a commit with no next one (the moment they stop being Active), and comes back with their next commit after that. People count these per month of the Window, with the people Active at each month's end. Tenure is the time from a person's first commit to their last, up to the Window's end. Bots are left out.
_Avoid_: churned, retained, attrition.

**Came, still here, left** (of the people of a repository):
A person came in the year of their first commit on the Mainline, is still here while they are Active, and left in the year of their last commit once they are Gone. The people who came in one year are followed month by month: how many of them committed in it. Merge Commits and Bots aside, each commit to its author.
_Avoid_: cohort (in the interface), retention, attrition.

**Life** (of a person in a repository):
Their commits week by week from their first to their last, over all the years, whatever the Window.
_Avoid_: career, timeline.

**Bus Factor set**:
The fewest people who together made more than 80% of a Window's non-Merge Commits (Bots aside), named, most commits first. Over the last year their number is Vitals' Bus Factor.
_Avoid_: core team, key people.

**Staleness**:
Time since the last commit touching a file, reported in buckets. Unlike Churn, it counts Bulk Commits — a file that was touched was touched.
_Avoid_: age, freshness, last modified.

**Code Age**:
The distribution of surviving code by when it was introduced. An answer says how it was measured (`by`): by lines, each line at HEAD counting for the year of the commit that last wrote it, which the Builder counts after a Build with who owns each line; or by files, each file's lines counting for the year (in the Overview, the quarter) the file first appeared, which a Pack can tell by itself and which stands until the lines are counted. Told for the whole repository and for each Place, by year, or by month while the oldest line is under three years old, with the middle age of the lines (half are older). "Older than a year" is the lines introduced more than 365 days before. Distinct from Staleness, which is per-file and backward-looking from now.
_Avoid_: code lifetime, Surviving Lines (a different, line-level measure).

**Hotspot**:
A file at HEAD of class Source (not a Prose File, Generated File or lockfile) with Churn of at least 3 in the Window, whose Churn and lines are both at or above the 75th percentile of the Source files at HEAD with Churn of at least 1. Hotspots are ranked by Churn times lines (the score), or by Churn times Complexity when asked (`rank=complexity`). A Hotspot has a Role; the Risk map lists code ones unless asked for others, and says how many of each other Role there are.
_Avoid_: hot file, risky file, churn hotspot.

**Complexity**:
How deeply a file at HEAD is indented, standing in for how hard it is to read: the sum over its non-blank lines of each line's indentation level (tabs, or spaces in the file's own indentation unit), with the mean level per non-blank line beside it as the figure that does not grow with size. Measured for Source files only.
_Avoid_: cyclomatic complexity (not measured), difficulty.

**Role**:
What a file is for, read from its path alone: dependencies (a manifest or lockfile), CI (`.github/workflows/`, `.gitlab-ci.yml` and the like), test (in a `test`, `tests`, `__tests__`, `spec`, `e2e`, `testdata`, `fixtures`, `__fixtures__`, `__snapshots__` or `__mocks__` folder, or named `*.test.*`, `*-test.*`, `*_test.*`, `*.spec.*`, `*-spec.*`, `*_spec.*`, `test_*`, `*.expect.*` or `*.snap`), docs (in a `docs` folder, or Markdown, reStructuredText, AsciiDoc or text), else code; the first that fits. Every row of an answer that names a file says its Role.
_Avoid_: file type, kind (a Commit Kind is about commits).

**List total**:
Every list in an answer says how many rows it has before it was cut to a page (`lists.<name>.total`), and can be asked for another page, order, path prefix or Roles. A Shared Report holds each list's first page only, and says so, except the Releases list, which it holds whole.
_Avoid_: count (of a page), top N as a finding.

**Knowledge Island**:
A folder in the Window with a Bus Factor of 1 (one person holds more than 80% of its commits) and at least 10 commits, whose holder is Active. A folder whose holder is no longer Active is code whose owners left, not an island.
_Avoid_: silo, single point of failure.

**Area**:
How the Risk map names a stretch of code that shares a verdict (owners left, owners quiet, led by one person): one folder, never the root. Where a folder right inside a listed one holds at least 80% of its Source lines and has the same verdict, the inner one stands for both, so one area is not listed at every depth; a folder inside a listed area is never listed again.
_Avoid_: module, component.

**Top folder**:
One of the folders a repository's code falls into first: the folders right under the root that hold a file people wrote at HEAD, or, while one folder holds at least 80% of the code lines and has two folders or more inside it, the folders right inside that one instead. Files outside them count as elsewhere. What falls and the Files screen's strip use these, those with the most code lines first; the hills and the age of the lines use Places.
_Avoid_: package, module, area (an Area shares a verdict).

**Place**:
One of the folders the work of a Window is told in, on the Overview's hills and in the age of the code. From the root, a folder with more than a quarter of the Window's counted commits (or a tenth while fewer than eight places carry the work) is split into the folders inside it, as far as that tells more, until eight to ten places carry the work. A folder that holds nearly all the commits of the one around it stands for it, and one whose commits mostly change its own files is not split. Dot folders, folders with under 1% of the commits and those past ten share a last row. A commit that changes two Places counts in both.
_Avoid_: Top folder (the folders right under the root, used by Files, Falls and Risk), module, package.

**Passed** (of two Places):
Said when the Place that leads now took the lead from another within the Window. A Place leads a whole calendar month with the most counted commits of it, at least five; the one that leads the last whole month passed the one that led the month before its unbroken run began, when that run is two months or more. The interface says it "took over from". With no such change nothing is said, and the two busiest Places are named with their share instead.
_Avoid_: overtook, trending.

**Led** (a month):
The person who made the most of a calendar month's commits (Merge Commits and Bots aside), a tie going to who made more in the Window. A month nobody committed in has no leader.
_Avoid_: top contributor, winner.

**Part** (of a person):
An Area in which one person is the main owner of more than half of the code lines, with who knows it next. What falls when a person goes is told part by part.
_Avoid_: responsibility, territory.

**Falls** (what falls if a person goes):
The code lines that have an Active main owner now and would have none without that person. Told by Top folder, by part and by file, and worked out ahead for every Active person who is a main owner. For someone who is not Active nothing more falls: their lines have no Active main owner already.
_Avoid_: at risk, orphaned.

**Next** (who knows it next):
Of a file, an Area or a folder: the Active person, its owner aside, with the most counted commits on it over the whole history. Nobody when no other Active person ever changed it.
_Avoid_: successor, backup, reviewer.

**Main owner**:
Of a file: the person with the most non-merge, non-bulk commits on the Mainline that changed it over the whole history; of a file only Bulk Commits changed, the person with the most of those. The Risk summary sorts code lines by their file's main owner's state (Active, Quiet, Gone, or nobody when no person ever changed it), so nested folders never count a line twice. Of a Hotspot: the person with the most of its commits in the Window.
_Avoid_: author, blame owner.

**File table**:
One row per file at HEAD for a Window: its Role, class, lines and Complexity, its Churn, fix commits and authors in the Window, when the Mainline first and last changed it, whether it is a Hotspot, and its main owner with whether they are Active, Quiet or Gone at the Window's end. It is paged, sorted and filtered by path prefix and Role like every list.
_Avoid_: file list, inventory.

**Risk trend**:
The Risk map over time, one point per calendar quarter from the Mainline's first commit to the anchor: its commits (Merge Commits aside) and the people who made them, the Bus Factor of the year up to the quarter's end, the people Active at its end, those whose first commit fell in it, those who stopped being Active in it (went quiet), and the Knowledge Islands of the year up to its end. Knowledge Islands count only folders of files still at HEAD.
_Avoid_: risk history, risk score.

**Affiliation**:
Who does a repository's work, by the domains of the addresses people commit with: over the non-Merge, non-Bot commits of the last 365 days, each person counts once, under the domain of the address they used most. Personal domains (`gmail.com`, `users.noreply.github.com` and the like) count as personal. A domain is listed when it has at least 2 people and at least 5% of the commits; a repository is company-led when its top domain holds at least 50% of the commits, else community. No address is ever shown.
_Avoid_: company, employer, sponsor.

**Elephant Factor**:
The fewest companies whose people made half of an Affiliation's commits from company addresses: domains taken from largest to smallest, every company domain counted, small ones too. Commits from personal addresses or with no domain are left out, and the share of commits they make is stated beside it. Unknown when no commit has a company address.
_Avoid_: organisation dependency, company risk.

**Direct dependency**:
A package declared in one of a repository's manifests at HEAD, counted once per ecosystem and name, with every manifest that declares it. Dependencies of dependencies are not listed.
_Avoid_: package, requirement, transitive dependency.

**Behind**:
How far a Direct dependency's version in use (the lockfile's, else an exact one in the manifest) is from the latest stable release on its registry: by majors, minors or patches (a leading 0 counts the next number as the major), how many stable releases came between, and how many days the latest came after it. A range in the manifest only says whether it allows the latest major.
_Avoid_: outdated, stale, drift.

**Priority**:
What to do about a Direct dependency, with its reasons: act (a known vulnerability in the version in use, or deprecated or archived at run time), plan (deprecated or archived in development, abandoned at run time, or two or more majors behind at run time), watch (one person, quiet, abandoned in development, or a major behind), fine, or unknown when neither its upstream nor its versions are known, or its registry or GitHub gave no answer and nothing else asks for a look.
_Avoid_: severity, risk score, health.

**Manifest history**:
Every commit on the default branch that changed a manifest, over the whole history: when each Direct dependency was first added and by whom, when one was removed (no manifest holds it any more), and each bump of its version, with how many of those bumps a Bot made.
_Avoid_: dependency churn, upgrade log.

### What we measure it over

**Window**:
The active time range that every panel is computed over. One of a fixed set of spans, changeable globally at any moment. The difference between two Windows is itself a finding. A Window ends at its anchor: the present moment when someone is looking, or the newest commit when the output must come out the same every time it is produced.
_Avoid_: range, period, timeframe, filter.

**Window before**:
The Window of the same length that ends where this one starts. A number of a Window is set beside the same number of the Window before; the whole history has none. The last year's is the 365 days before it.
_Avoid_: previous period, comparison range.

**Yours** (the reader's part):
What one person made of what a drawing shows: their commits along the same periods and in the same folders as everybody's. The stored answers know no reader, so it is asked beside them for any person of the repository (`/api/yours`) and needs no Build of its own.
_Avoid_: my view, personalised report.

**Index**:
The complete set of facts extracted from a repository by walking its history once and reading its HEAD tree once. Everything the tool displays is derived from the Index alone.
_Avoid_: database, cache, model, store.

**Facts**:
What answers read of an Index, worked out from it once and kept beside it for as long as it is held: who made each commit and on which day, which commits touched each file, folder and person, and what each path says. They hold nothing the Index does not say, each part is made the first time an answer needs it, or by the engine service ahead of that while it is asked nothing, and none is ever written to a file.
_Avoid_: cache, derived index, precomputed answers.

**Stored Index**:
A repository's Index as the Site keeps it, in Postgres: every commit with its Changeset and its Mainline, its files and folders, its people, and its HEAD. A Build appends the commits it has not seen and fills in the Lines Changed counted since; a rebuilt engine cache starts a new one. The Site looks rows up in it (the Commit List, a person's commits on a day, branches, pull requests); every screen's answer comes from its Pack.
_Avoid_: index tables, commit store.

**Pack**:
A repository's Index at one head as the engine service reads it, with its people already resolved to their GitHub logins and colours, its Mainline, and no email address. Each publish of a Build writes a new one, which never changes; the Stored Index names the current one. Compressed in R2; the engine service unpacks it once onto its disk and reads its columns in place.
_Avoid_: snapshot, bundle, cache, export.

**Kept Report**:
Everything a Report is made from, laid out in the engine cache by the last command or Build that worked it out, so the next one opens it instead of working it out again. It is used only while nothing it depends on has changed (HEAD, the refs, the mailmap, the commits blame passes through, the accounts, the program's version), says nothing of when a Window ends, holds the email addresses in a file of their own, and never leaves the machine. Not to be confused with a Pack, which the engine service answers from and which holds no address.
_Avoid_: cached report, snapshot, local pack.

**Kept Pack**:
A Pack a Copy answers from, with its stored screens and Atlas. A later Build replaces it as the repository's current one but does not delete it; it goes once no Copy needs it.
_Avoid_: archived pack, pinned pack.

**Mainline**:
The commits of a Stored Index that the default branch holds: every commit reachable from HEAD, and among them the first-parent line, the commits HEAD itself went through. The Stored Index also holds commits only other branches and tags reach, which never reached the default branch; the Mainline tells them apart. A Build brings it up to date from the commits added since, walking only the new part of the first-parent line, and works it out again whole when that line no longer runs through the head it was last worked out for, since a merge can bring older commits into it. Every number of a Report counts the Mainline only: its totals, people, Windows, Maintainers, Ownership, Churn, Change Coupling, Risk, CODEOWNERS and when a file was first and last changed. Commits only other branches reach belong to Branches and pull requests and to a lookup by sha; the Overview says how many commits and people it left out for that, and the Commit List marks each commit as on the default branch or not and shows the default branch's unless asked for every branch. For a run of the CLI on a local repository, the default branch is the branch checked out (HEAD); for `review`, the base branch. When no Mainline is known (a repository without HEAD), every commit counts.
_Avoid_: main branch, trunk, reachable commits.

**Main Arrival**:
When a commit of the Mainline reached the default branch: the committer time of the first-parent commit that brought it there. A commit on the first-parent line arrives by itself; a commit made on a branch arrives with the merge that first brought it in, however long before it was written.
_Avoid_: merge date, landing, integration time.

**Release range**:
The commits a release brought, from a base tag to a tag: the commits the tag reaches that the base does not. When both tags are on the Mainline, base first and reached by the tag, these are the Mainline commits whose Main Arrival is later than the base commit's and no later than the tag commit's. The default base is the stable tag of the same Tag family with the highest version below the tag's that the tag reaches (the highest it reaches when none is lower; without the commits' parents, the one that arrived before it). A tag with no base brings every commit it reaches. A base the tag does not reach is still answered, and the release says the two diverged. A first-time contributor made no commit the base reaches. Lines Changed are counted on the Mainline first; a release holding commits off it whose lines are not counted shows none and says so.
_Avoid_: changelog, diff, tag range.

**Tag family**:
The tags named by the same text before their version: `eslint-plugin-react-hooks@7.1.1` and `cli-v1.2.3` are each a package's family; tags named by a version alone (`v19.1.0`, `15.2.0`) are the plain family. The main family is the plain one when there is one, else the one with the most stable tags; the Releases list shows it by default. A tag with no version (`status`) has no family.
_Avoid_: tag prefix, package tags.

**Channel**:
Whether a tag is a stable release or a pre-release: a pre-release has a part after its numbers (`-rc.1`, `-beta`, `-alpha`, `-canary`, `-next`, `-experimental`) or is all zeros (`0.0.0-…`). Only stable tags are default bases unless a pre-release base is asked for (`channel=pre-release` on a release: the newest earlier pre-release of the family, `1.2.0-rc.1` before `1.2.0-rc.2` before `1.2.0`); the Releases list shows stable tags by default. A tag's Release line is its major and minor number (`19.1`), and its step is major, minor or patch from its base.
_Avoid_: prerelease flag, stability.

**Release event**:
One release as the release rhythm counts it: a stable tag of the main family, with every such tag less than 24 hours after the one before it counted in the same event, so patch tags pushed together on several release lines are one event. The typical gap is the median gap between events, in the last 365 days in Vitals, Compare and Org, and also over the whole history in the Releases summary. The Releases summary also counts events per year for each Channel, and how many patch releases came within 7 days of the release they patch.
_Avoid_: release day, tag date.

**Released in**:
The first release that holds a commit, by ancestry: the oldest tag that reaches it. The first stable release of the main family is named first, and the first tag of any family or Channel beside it. A pull request is released in the release that holds the commit it was merged as.
_Avoid_: shipped in, deployed in.

**Unreleased work**:
The Release range of HEAD from the newest stable tag of the main family on the Mainline: its commits, people, and how many days the oldest of them has waited since its Main Arrival.
_Avoid_: pending changes, next release.

**Waiting** (for a release):
The commits that have reached the default branch and are in no stable release of the main family yet, counted at the end of each day by their Main Arrival: they pile up until a release takes them. Before the first stable release every commit waits; a repository without one has no such count.
_Avoid_: backlog, queue, unshipped.

**Changeset**:
The set of files a single commit touched, along with how each was touched. The Index stores Changesets rather than aggregates, which is what makes the Window changeable without re-reading the repository. A Merge Commit's Changeset holds only the files it changed relative to every parent, such as a conflict resolution, never the branch it merged.
_Avoid_: diff, commit contents, file list.

**Trail**:
Which version of each file every commit of the Index made and which it replaced, and what each Merge Commit took from which parent. The history walk writes it down as it goes, since it reads the trees that say so; the line pass and the Ownership of lines read it in place of the history. Kept beside the Index in the Repo State.
_Avoid_: history file, blob index, change log.

**Kept hunks**:
Where two versions of a file differ, in lines: how many are the same, how many gone and how many new, one place after another. The line pass finds them to count Lines Changed and keeps them, so that whose a line is follows from them and not from the files. What it never compared (a Merge Commit's versions, a Bulk Commit's) has none and is compared when it is asked for.
_Avoid_: patches, diffs.

**Lines Changed**:
The lines a change added and removed, counted as `git diff --numstat` counts them by a pass that runs after the first screen: the Mainline first, newest first, then the commits only other branches and tags reach. The pass never counts Bulk Commits, lockfiles or Generated Files, nor a change to a binary file or to a file over a megabyte: each is not counted, which is shown as such and never as zero. A pass given a time budget stops when it runs out; the commits it did not reach are its lines left, not counted until a later pass counts them. The Site shows a repository's Lines Changed once the Mainline's are all counted. A person's Lines Changed also leave out Merge Commits and commits named in `.git-blame-ignore-revs`. One of several views of what a person did; never combined with the others into a score.
_Avoid_: LOC, churn, impact, productivity.

**Report clock**:
The one clock every date of a Report is told on: the offset from UTC that most of the Mainline's commits by people carry. Days, hours and the order of commits, releases and Windows all follow it, whoever wrote them. Words like "3 hours ago" count back from now, never from when the Report was read; in a Copy they count back from when the Copy was made. Only the hours a person works are told on each author's own clock.
_Avoid_: anchor (the moment a Report was read), local time.

**First review**:
The first review of a pull request by a person other than its author. Bots never count, as nowhere: a security scanner that comments in four minutes reviewed nothing. How long it takes is the median over the pull requests opened in a Window that got one, the same number on every page that names the same Window; another Window is named beside its number. It is called usual, and a pull request late against it, from five of them on.
_Avoid_: pickup time, first response (which counts comments too).

**Commit count**:
The non-Merge Commits on the Mainline in a Window, Bulk Commits and Bots' included, the same number wherever commits of a repository are counted. Where a person's own commits stand beside it, what Bots made is said. A person's count leaves out nothing but Merge Commits.
_Avoid_: activity, contributions.

**Merge Commit**:
A commit with more than one parent. Its Changeset is usually empty. Excluded from Churn, Change Coupling and Ownership.
_Avoid_: merge, pull request.

**Bulk Commit**:
A commit touching more than a configured number of files. Excluded from Churn, Change Coupling and Ownership because reformats, lockfile regenerations, and vendored drops would otherwise dominate every ranking, and its Lines Changed are never counted.
_Avoid_: large commit, mega commit, noise.

**Commit size**:
How many files a non-Merge Commit changed (its Changeset), shown in ranges, as the median and 90th percentile per week or month, and with the Bulk Commits marked. A person's commits on the People screen count Bulk Commits; the Risk map leaves them out.
_Avoid_: diff size, PR size.

**File Identity**:
The identity of a file across its history, preserved through exact renames so that moving a file does not sever its past. A file lives at one path at a time. A file created later at a path another file moved away from is a different file; a file deleted and re-added at the same path is the same file.
_Avoid_: path, filename, file key.

**Author Identity**:
A single person, resolved from the several Signatures they have committed under (ADR-0011): the repository's own mailmap, the same address in any case, GitHub's noreply addresses by account number, addresses GitHub links to one account, the same full name, and a login named by a person who has none. The last three are Merges, shown and undoable; anything less certain, such as a one-word name, is surfaced as a suspected duplicate rather than merged.
_Avoid_: author, committer, contributor, user.

**Merge** (of identities):
Joining two addresses into one Author Identity on evidence weaker than the address itself: the same GitHub account, the same full name of two or more words that is not a placeholder, or a person with no GitHub login whose name, or the part of an address before the `@`, is another person's login (case aside) in the same repository, when it names exactly one such person. A noreply address `12345+login@users.noreply.github.com` gives its login. Every Merge is shown on the person ("merged 2 identities"), and the user can undo it; the undo is kept in the cache directory, never in the repository. Not to be confused with a Merge Commit.
_Avoid_: dedupe, alias, link.

**Bot**:
An automation account, recognised by a `[bot]` suffix or a short list of known accounts such as `github-actions`. Its commits count as activity, but a Bot is never ranked among people, never holds a folder and gets no colour.
_Avoid_: agent, automation, service account.

**Co-author**:
A person a commit's `Co-authored-by: Name <address>` trailer names, as GitHub writes for pair work and for a squash merge of several people's commits. The trailer is a Signature like any other, resolved to an Author Identity through the mailmap and the Merges; a Bot, or the commit's own author, is no Co-author. A co-authored commit counts toward each Co-author's commits and active days, and is also shown as their co-authored count. Lines Changed, Ownership, Knowledge and the Bus Factor stay with the author alone: blame cannot split lines between people. So does a count of People: "1,955 people" is how many made a commit themselves, on every page, and a list of people may name Co-authors beyond it.
_Avoid_: pair, collaborator, contributor.

**Signature**:
One name-and-email pair exactly as it appears on commits. The Index records Signatures; which Author Identity each belongs to is resolved on top, so editing a mailmap never requires re-reading history.
_Avoid_: alias, raw identity, email.

**Local Time**:
When a commit's author made it, on the author's own clock and calendar: the time zone recorded on the commit, applied to the author time rather than the committer time. The rhythm of a team (its busiest hours and weekdays, its nights and weekends) is measured in Local Time.
_Avoid_: timestamp, commit date, time of day.

**Landing Day**:
The day a commit entered history, on the Report clock. It is what places a commit in a Window, so calendars, weeks, months, active days and streaks count Landing Days, and two people's commits of one moment are on the same day. It differs from the day of its Local Time for a commit rebased or amended after it was written, and for one made where the clock reads another day.
_Avoid_: commit date, merge date.

**Commit Kind**:
What a commit is (feature, fix, docs, refactor, test, performance, style, build, chore, revert or other), the first of these that tells: a conventional prefix (`feat:`, `fix(parser):`); `Revert "…"`; the first word of the subject once a leading Commit Scope is taken off (Fix, Add, Remove, Bump, Docs, Test, Optimize and their kin); the Roles of the files it changed (only tests is test, only docs is docs, only CI or dependency files is build). A commit none of these tells is Other, and a Merge Commit is always Other. Answers that count kinds say how many were told by prefix, by first word, by files, and how many not at all.
_Avoid_: commit type, category, label.

**Commit Scope**:
The part of the code a commit names before its message: the scope of a conventional prefix (`fix(parser):` gives `parser`) or a leading one (`[DevTools] Fix …`, `mm/slab: fix …`), a short word or path, kept in lower case. A sentence with a colon in it (`Fix crash: when …`) has none.
_Avoid_: component, subsystem, area (an area is a folder).

**Prose File**:
A file a person wrote to be read rather than run: Markdown, reStructuredText, AsciiDoc, plain text. Counted in Churn, Ownership and Change Coupling, but never among the largest files, since size measures code.
_Avoid_: docs, documentation file, text file.

**Generated File**:
A tracked file that no person wrote and nobody should be asked to look at — lockfiles, minified output, ORM snapshots, vendored trees. Excluded from every ranking.
_Avoid_: artifact, build output, ignored file.

### What we produce

**Overview**:
The screen a Report opens on: the repository's story at a glance. Its size, age and languages, how the Window's commits fell over time, who wrote them, and facts worth sharing. Its files are those at HEAD less Generated Files, vendored and binary ones, which it counts apart; the Code window lists every file in the tree.
_Avoid_: dashboard, home, summary.

**Map**:
The code at HEAD drawn as nested rectangles, each as large as its lines of code, coloured by Churn, by Staleness or by who holds it. Entered one directory at a time.
_Avoid_: treemap, tree view, file browser.

**Card**:
One of a set of images made for sharing, about a person, a person in a repository, a Versus or a repository: one React component, shown on the Site, embedded in a README as animated SVG, and used as a PNG link preview (ADR-0021). Each comes in three shapes, the Card, a strip and a link preview, all of the same drawing. The tool's growth mechanism, treated as a product feature. Its words never touch its drawing: the drawing keeps to a box of its own, the words to the room left. The share of lines that still run is shown only by the rule of Surviving Lines' share, never above 100%.
_Avoid_: summary image, badge, widget (and report, which is the Report).

**Embed**:
A Card placed in a README or elsewhere by its address, served from a stored copy that never waits on GitHub.
_Avoid_: badge, widget, stats image.

**Report**:
A repository's story told screen by screen (the Overview, Activity, People, a person, the Map, a file) for a Window. On the Site the standard screens of the Windows all, 1y and 90d are worked out from the repository's Pack once per head and stored with the Report; the engine service answers every other screen from the Pack, for any dates, and its Commit List is rows in the Stored Index. A Shared Report carries every screen's answer for its Windows, written ahead of time on someone's machine, and answers only what it was written with.
_Avoid_: export, snapshot, dump.

**Shared Report**:
A Report someone uploaded from their own machine, with `commitscape share` or a bare `commitscape`, so another browser can open it, locked with a key that exists only in its link. The Site stores it without being able to read it; its Commit List stays inside it and is searched in the browser. It expires after hours, and anyone with the link can delete it. It holds every Section for every Window (the Risk map ranked both ways, and the Risk map of each of a Window's 30 busiest people if they left), each list's first page with its total, the Releases list whole with the Release of its newest 20 tags (each row says whether its Release is held, `detail`), and which release holds each of the newest 100 commits. It must stay under 25 MB.
_Avoid_: session, tunnel, upload, snapshot.

**Copy**:
What a link somebody signed in shared opens, for anyone who has it: a public repository's Report, a comparison, a Profile, a Versus, a Proof of Work or an organisation, as it was the day it was made, holding only what everyone could see then. It is never brought up to date: a Report's Copy answers every Window from the Kept Pack it was made with, and what it was made without it says it does not have. A Copy about repositories (a Report, a comparison) ends when one of them Closes; one about people or an organisation stops showing that one. Otherwise it is kept until its maker deletes it, in Settings or with their data. Not to be confused with a Shared Report, which someone's own machine built and locked.
_Avoid_: snapshot, export, public link, share (say Copy, or shared link in the interface).

**Closed**:
Said of a repository from the moment the Site learns not everyone can read it any more: it turned private, was deleted, or GitHub or its owner ended access to it. No Copy made before then shows it again, even once it is public again or another repository takes its name.
_Avoid_: hidden (that is a person's choice), revoked, taken down.

**Section**:
One answer of a Report under one name, its path (`/api/risk`), drawn the same way on the Site and in a Shared Report, and printed as the same JSON by `commitscape get <path>` from a local repository. Most are worked out from the history at a head, for a Window or for the whole of it; a Head Section and a Gathered Section are the two kinds that need more.
_Avoid_: widget, panel, module, endpoint.

**Head Section**:
A Section worked out when the history is read, from what a Pack does not keep, such as people's email addresses, and kept with the Report's head. Affiliation is one.
_Avoid_: precomputed section, build section.

**Gathered Section**:
A Section read from outside the history (GitHub, package registries) and from the manifests and the CODEOWNERS file at HEAD, which can change while the head does not. It is read again when it is a day old; a Shared Report holds it as it was read when it was written, or without it when nothing outside was asked.
_Avoid_: live data, external data, fetched section.

**Signs** (of life):
Six numbers of a repository told for 49 moments over four years, a twelfth of a year apart and ending at the anchor: for the year up to each, its commits, its people, the median days between Release events, the Bus Factor and, on the Site, the first review; and the share of the code whose main owner at that moment was not Active at it, over the code files at HEAD that were there by then, at the lines they have now, since how long they were then is not kept.
_Avoid_: health score, KPIs.

**Digest**:
One week of a repository, Monday 00:00 to Sunday 23:59:59 in UTC (not on the Report clock, so the same week everywhere it is sent), made on the Site: its commits on the Mainline as **Commit count** counts them, the people who made those no Bot made, the people whose first commit came that week, the pull requests merged and the releases (tags of the week and GitHub releases published in it), and how its Vitals' status, Maintainers and Bus Factor changed from the week before. The Vitals are read once a week, when the last whole week is first asked, so a week before the first reading has nothing to compare. Issues are not counted week by week. A person can read it on its screen, in an RSS feed whose address carries one of their API tokens, or have it posted each Monday to a Slack or Discord incoming webhook of theirs.
_Avoid_: newsletter, report (a Report is the whole), pulse.

**Signals**:
What others say of a repository, as a Gathered Section: its OpenSSF Scorecard result (the date it was scored, its score and each check's), GitHub's community standards (README, licence, code of conduct, contributing, issue and pull request templates, security policy), how many packages depend on each package it publishes (from deps.dev, for npm, Cargo, Maven and PyPI packages whose source deps.dev says is this repository, at most ten, at the version deps.dev installs by default), and its stars and forks over time (GitHub's lists, oldest first: every page when there are at most 30 pages of 100, else 30 pages spread evenly; GitHub lists only the first 400 pages, and lists stargazers only to a repository's admins and collaborators). A part that could not be read says why.
_Avoid_: health score, popularity, reputation.

**Vitals**:
Whether a repository is still kept, at a glance: its status, its Maintainers and Bus Factor, how often it releases (Release events in the last year and the median gap between them), how much of its code is older than a year, its commits and people over 24 months, the share of the last year's changes to code files that the busiest 20% of them took, and its code lines by whether their main owner is Active, Quiet or Gone. Its status is Active with at least one Maintainer, Quiet with a commit in the last 365 days but no Maintainer, Abandoned with no commit in 365 days (shown as "No commits in a year", since a finished library may still be looked after), and Archived, over all three, when GitHub says it is archived.
_Avoid_: health score, repository health, grade.

**CODEOWNERS check**:
The repository's own CODEOWNERS file (in `.github/`, the root or `docs/`, as GitHub looks) set against its history in a Window: the share of the files at HEAD whose deciding rule (the last that matches) names an owner, each owner it names with whether they are still Active (a team cannot be checked from commits), and the folders the CODEOWNERS rules worked out from the commits give owners to where the file names none of them.
_Avoid_: CODEOWNERS audit, CODEOWNERS lint.

**Commit List**:
One short row per commit (who, when it was written and, when that was another day, when it landed, its subject line, its Commit Kind and Commit Scope, how much it changed), read a page at a time. On the Site the rows are kept in Postgres and searched there; in a Shared Report they are searched in the browser. It names people but never shows their email addresses.
_Avoid_: log, history, search index.

**Moment**:
One event in the project's life, on the Overview's story line: the first commit, a release, someone who made a real share of the commits joining or leaving, the busiest day, the biggest clean-up, a quiet stretch, a change of main language.
_Avoid_: event, milestone.

**Files** and **One file**:
The two pages a repository's files are read on, at the Build's head. Files shows the whole repository as one strip that is also the way in (a folder as wide as its lines, its folders coloured by commits a file, saying which folder they are inside when the Top folders are not at the root) and the tree of folders and files from the repository's root, every one of them, counted or not, each folder opened on demand, with who commits most, Hotspots marked, a search by name and the list of Hotspots. One file shows its text with the lines coloured by the year each was written or by who wrote it, blame beside them, a map of the whole file to jump in, its main owner, what changes with it and its History. The address says which folder is open, which file, which lines and how they are coloured (`code`, `line`, `end`, `by`, `view`).
_Avoid_: code window, code tab, file viewer, explorer.

**Universe**:
The repository's whole default-branch history as a map to explore: one hex for every file the default branch ever had, laid out by folder, rising from the sea when a file is born and sinking when it is deleted, its foundations left under shallow water, replayed by Main Arrival and coloured by who holds it, by role, by Staleness or by language. It is made from the Atlas.
The interface calls this page **Terrain** (`TERRAIN` in `packages/ui/src/words.ts`); code, addresses and data keep Universe.
_Avoid_: galaxy, 3D view, city.

**Atlas**:
The compact binary history the Universe is made from: the files, folders and people of a Pack and every commit on the Mainline by when it arrived, Merge Commits left out, with each file's Complexity at HEAD and its main owner and whether they are Active, Quiet or Gone at the anchor. The Builder makes it once per Pack, from rows the Build writes beside it, and stores it before the Pack is published; the Site only sends it, and makes it itself only for a Pack the Builder did not.
_Avoid_: payload, snapshot, graph.

**Branch state**:
What a branch other than the default one is doing now: In flight (a commit within 30 days, or an open pull request while something moved within 90), Waiting (no open pull request, a commit 30 to 90 days old), Abandoned (nothing moved for 90 days, a pull request open or not), or Merged (the default branch already holds its work, by merge, squash or rebase). A merged branch is offered for deletion only when nobody needs it kept: never the default branch, one an open pull request starts from or goes into, one pull requests were merged into, a long-lived name (main, develop, dev, staging, release/*, gh-pages and the like) or a Bot's working branch (release-please, Renovate, Dependabot, changesets), and none until every pull request is read. A Bot's branches are left out of the open ones. Commits that several branches hold are counted once.
_Avoid_: stale branch, active branch, dead branch.

**Version line**:
The tags a repository named only by a version (`v19.1.0`, `15.2.0`) gathered by their major number: `v19.x`, `v15.x`, `v0.x`. Tags named by a prefix before the version (`ignore-0.4.3`) are a family of their own. A line's usual gap is the middle of the gaps between its newest days with a release, counting tags made on one day once.
_Avoid_: release train, release family.

**Size bucket**:
How large a pull request is by the lines it added and removed together: XS under 10, S under 50, M under 250, L under 1,000, XL beyond.
_Avoid_: T-shirt size, diff size.

**Idle**:
An open pull request with no update on GitHub for 90 days or more.
_Avoid_: stale pull request, abandoned.

**Closing pull request**:
A pull request that says it closes an issue of the same repository, by a closing keyword or a link GitHub keeps (`closingIssuesReferences`, the first five). An issue leads through it to the commit it was merged as, that commit's files and the release that first held it.
_Avoid_: fix, linked pull request.

**Cycle stage**:
A part of a merged pull request's life, from what the Site stores: first commit to open (the first commit's author date), open to First review (over those opened in the Window, as everywhere), First review to first approval, and approval to merge. Each stage counts only the pull requests with both of its ends; one without them is unknown, never zero.
_Avoid_: lead time, DORA.

### Where it runs

**Site**:
The hosted website, for people signed in: Profiles, any public GitHub repository's Report, a person's Connected Repositories and Versus. Cards, Copies and Shared Reports open without signing in; anything else asks to sign in, in the same words whatever was asked for, before a repository is looked up. The Landing page is not part of it.
_Avoid_: dashboard, cloud, platform, web app.

**Landing page**:
The public page that says what commitscape is and leads to signing in: a static page apart from the Site, holding no data. Its Cards are the Site's.
_Avoid_: home page, marketing site.

**Repo State**:
What the Builder keeps of a repository between its Builds so the next one reads only what is new: the engine cache, which holds its Index, its Trail, the Lines Changed already counted with their kept hunks, the Ownership of lines and its HEAD's files. It lives on the Builder's disk for days and, sealed with a key only the Builder has, in R2 for months; a Build whose disk lost it brings it back from R2, and only one without either reads the whole history again.
_Avoid_: cache (the folder it lives in), snapshot, checkpoint.

**Builder**:
What reads a repository's history for the Site: it clones the repository, runs the same engine the CLI runs, loads the Stored Index into Postgres and stores the Pack in R2. The Site never runs git.
_Avoid_: worker, backend, crawler.

**Build**:
One run of the Builder for one repository, from clone to published Pack, in two phases at once: a clone without old file contents gives a Report without Lines Changed, shown at once, while the file versions of the default branch and the tags are fetched into it to count them, and that Report replaces it. Quiet Builds that follow count the lines left, such as those of commits only other branches hold. Once every line and its Surviving Lines are counted, a repository's Builds read a clone without file contents and fetch only the file versions they read. A repository's Report is rebuilt when someone asks for it and it is more than a day old, or after a push where commitscape's GitHub App is installed. A Build whose Report is whole (every line counted, built within a week) ends at once when the default branch's head has not moved since, and the Report counts as current from then. A seed repository is built again when its head moved and someone viewed it since its last Build, and at least weekly.
_Avoid_: job, scan, analysis, refresh.

**Engine service**:
What answers the Site's questions about a repository from its Pack: every screen of its Report for any Window, the Code window, Commits under a folder and the Universe's rows. Only the Site asks it, over a private network, and like the Site it never reads git.
_Avoid_: API, backend, server, engine (the engine is the code that reads git, wherever it runs).

**Connected Repository**:
A repository someone let the Site read by choosing it in commitscape's GitHub App. Its Report is shown only to people who can see the repository on GitHub.
_Avoid_: linked repo, imported repo, private repo.

### People

**Profile**:
Everything commitscape shows about one GitHub login: their totals, their Archetype and Achievements, and the per-project breakdown. GitHub's facts show at once; the engine's numbers stream in when their Builds finish. Every number others see counts public work only, whoever's token read it. Private work is a number of its own, never added in and always said to be private, and others see it only when its person chose to count it. Its own person sees how much of their work is in private too. The last 12 months are 365 days, ending today. A year GitHub did not answer for is left out and named, never counted as zero.
_Avoid_: account, user page, dashboard.

**Hidden**:
Said of a Profile whose person chose to stay out of comparisons: it appears in no Versus or other person's Standings, and Copies of their Profile or a Versus with them open nothing while they stay out.
_Avoid_: private profile, opted out.

**Surviving Lines**:
The lines at a repository's head that blame attributes to a person, passing through Bulk Commits and ignored revisions, leaving out Generated Files, Prose Files and files over a megabyte (ADR-0022). Passing through gives a changed line to the commit before only when the two are the same once whitespace is removed; any other line a reformat changed stays with the reformat. Counted for everyone at once, once per head, as a sum over the head's Ownership of lines; "counting" until that is whole, "not counted" when it is over its time budget, never an estimate. The same count says how many of them were written in each year, by the commits' author years in UTC.
_Avoid_: lines owned, code alive, impact.

**Ownership of lines**:
Which commit each line of a head's Source files came from, as blame says, kept per head in the Repo State as runs of lines. It is worked out from the Trail, which says what each version of a file was made from, and the kept hunks, which say where the two differ. A new head keeps it for every file whose version is still the one the earlier head had, and follows the rest back only as far as such versions. Surviving Lines are summed from it. Not to be confused with Ownership, which counts commits.
_Avoid_: blame cache, attribution.

**Standing**:
What counting everyone's Surviving Lines at one head came to, with when the lines of each folder were written. Kept beside the Ownership of lines it was summed from, so that asking again at the same head, with the same people and settings, counts nothing. Not part of the Repo State: a Builder sums it again.
_Avoid_: result cache, totals.

**Survival**:
A person's Surviving Lines as a share of the lines they added in that repository (their Lines Changed). Shown only when both are known and it is at most 100%: an import left out of Lines Changed as a Bulk Commit can keep more lines than were counted as added.
_Avoid_: retention, survival rate, code quality.

**Standing**:
Where a person stands among a repository's people in one view, counted from the top; people who tie share the higher place. **Standings** are every person's Standing side by side, view by view, never combined into a score. A Bot has no Standing and is not counted among how many there are. A private repository's Standings are shown only to people who can see it.
_Avoid_: score, rating, leaderboard position.

**Proof of Work**:
What a person shipped in a chosen period, grouped by repository and month, with links: merged pull requests and commits. A merged pull request and the commit that merged it are one piece of work, counted once, as the pull request. What is on it is chosen by owner, one row for each owner with a box for all of its repositories, or by repository; the address leaves out all of an owner's with `owner/*`. Its person can share it as a Copy, which never names a private repository and says how much private work there was only if they choose so. Also downloaded as Markdown or PDF.
_Avoid_: report (that is the Report), timesheet, invoice.

**Versus**:
Two Profiles side by side, with a winner for each view and no overall winner. Who leads a view is told only once both people are read; until then it says which one is still being read.
_Avoid_: battle, duel, comparison score.

**Archetype**:
A label for how a person works, from a written rule over their public work, shown with its rule and the same for everyone who looks, themselves too. Nobody under 50 contributions has one. The rules are tried in this order, and the first that fits is theirs (the others show as "also"):
- **Reviewer**: gave more reviews than they opened pull requests, and at least 20 reviews.
- **Janitor**: removed more lines than they added in their merged pull requests, and at least 1,000 lines.
- **Firefighter**: at least half of their merged pull requests, and 10 or more, are fixes: titled fix, hotfix or bugfix, or a conventional fix:.
- **Polyglot**: committed in five or more languages, each at least 5% of their commits, by the main language of each repository.
- **Marathoner**: a streak of 30 days or more in a row with a contribution.
- **Builder**: merged 25 or more pull requests, adding at least twice the lines they removed.
_Avoid_: personality, type, persona.

**Achievement**:
A milestone a person reached, from a written rule, shown with the day it was reached when that is known. Each has a Card. The set:
- **Merged into a 10k-star repository**: a pull request of theirs merged into a repository with 10,000 stars or more, as it has now.
- **100** and **1,000 pull requests merged**.
- **100** and **1,000 reviews** of others' pull requests.
- **Removed 10k lines in one pull request**: a merged pull request of theirs that removed 10,000 lines or more.
- **A 30-day** and **a 100-day streak** of contributions.
- **10,000 lines still running**: Surviving Lines at the heads of the repositories commitscape has read.
- **A line that has survived five years**: a line of theirs still at a repository's head, from a commit authored five years ago or more.
_Avoid_: badge, trophy.
