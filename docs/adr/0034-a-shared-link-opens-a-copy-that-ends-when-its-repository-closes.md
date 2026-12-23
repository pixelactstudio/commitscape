# A shared link opens a Copy: what everyone could see that day, from a pack kept for it, until its repository closes

Using the Site needs an account, and a shared link needs none. Somebody signed in can share a Report, a comparison, a Profile, a Versus, their Proof of Work or an organisation. The link opens a **Copy**: that thing as it was the day the link was made, in every Window for a Report, never brought up to date, never a Build, never a question to GitHub. A Copy stops showing a repository from the moment the Site learns that it is no longer public.

## Status

accepted (2026-12-23). Builds on ADR-0028 (immutable packs) and ADR-0031 (stored screens). ADR-0016 (the encrypted Shared Report) stands unchanged and stays the only way to share a private repository. Replaces the `proofs` table: links to Proofs of Work shared before keep working as Copies.

## Context

The owner decided three things. Nobody without an account can ask for a Report, and a visitor who tries is told the same thing whatever they asked for. A link somebody shares opens for everyone, and shows what they shared rather than what the repository is today. And when a public repository turns private, links to it must stop working.

The third pulls against the other two. A page with a live link behind it could check GitHub on every view, but then a visitor without an account spends somebody's GitHub allowance, and the link shows today's numbers. A frozen file is simple, but nothing ends it.

Packs help. A pack never changes once published, every Window of a Report is answered from it, and only the cleanup after the next Build deletes it. So the copy of a Report is a pack that is not deleted.

## Decision

### Without an account

- `resolve` (`apps/site/src/server/repos.ts`), which every lookup and Build goes through, refuses somebody signed out before it reads a row, counts a lookup or asks GitHub. The words are the same for a public, private, unknown or impossible name.
- The gate refuses the rest: pages redirect to sign in and back, the API and server functions answer 401. Open to anyone are the pages a link opens, reading Copies (`GET /api/copies/<id>/<part>/<what>`), Cards, Shared Reports and what the gate already let through.
- On a page a visitor can open, pressing something that needs an account opens a pop-up with fixed words. What was pressed is kept in the browser tab for 15 minutes and done once they are back on the same page. The page to come back to is checked on the server to be one of this Site's.
- MCP needs a personal API token, as before. The Site's own MCP token is the operator's secret: it reads stored Reports and cannot look a repository up.

### What a Copy is

- A row in `copies`, one gzipped JSON body in R2 per part (`copies/<id>/<part>.json.gz`), and the repositories in it in `copy_repositories`. The id is 128 random bits; the address in front of it is for people to read, and a wrong one redirects to the right one.
- **A Report's Copy keeps the pack** it was made from, with its stored screens and Atlas (`kept_packs`, `copy_packs`). Everything that deletes packs skips a kept one; cleanup deletes it once no Copy uses it and it is not the live one. Many Copies of the same Report share one pack. The body holds only what is not in the pack: GitHub's facts, logins, releases, titles of up to 20,000 pull requests, the Gathered Sections, the lines by the year they were written, how long pull requests waited and who reviewed whom in the four Windows, and the first page of the pull request, issue and branch lists. A comparison is two to four such parts.
- **What was not kept is said to be missing**, and is not fetched: file text, blame, conversations on pull requests. The page offers to sign in.
- A quick pack, without line counts, is not shared; the Report is still being read.
- The other kinds are one body each, worked out as somebody who is not the maker would see them: `scope: "public"`, no private rows, no private work a person shows only on their own Profile. A Proof of Work never names a private repository; its person may let it say how much was done in them. The earlier choice to name some of them in a link is gone, and older links lose those names.
- Whether the repository is public is asked of GitHub at the moment a Report is shared, past every cache. When GitHub cannot say, no link is made.

### When a repository closes

- A repository **closes** when the Site learns that not everyone can read it: from the webhook (deleted, made private, or carried as private by any event), from removing or uninstalling the App, from a lookup or Build GitHub answers with "not found", from a listing that shows it as private, or because another repository has its name now. `closings` keeps a row for its GitHub id, its name and its earlier names, with the time.
- **On each read** the Site compares a Copy's repositories with `closings` and with the state of their rows, in its own database. A closing at or after the moment the Copy's data was read counts.
- **The rule**: a Copy *about* repositories (a Report, a comparison) ends whole when any of them closes. A Copy about people or an organisation leaves out every list entry that names the repository, in a field, a link or a sentence, and ends if it is named outside a list. Its totals stay as they were that day; a total names nothing. The page says how many repositories were taken out.
- It is for good. A repository that is public again does not bring old Copies back, and one that takes the name of a closed one does not inherit them.
- The state is checked before an answer is worked out and again after, so one that closes meanwhile is not sent. Making a Copy checks last, inside the transaction that stores it.
- No webhook reaches the Site for a repository without the App. The Builder's cleanup asks GitHub about the repositories in Copies every six hours, 500 at a time, a hundred to a request. An unclear answer closes nothing and is asked again.
- Cleanup deletes Copies that ended whole.
- What a person chooses about themselves holds for Copies too, while they choose it: a Copy of a Profile or a Versus opens nothing while a person in it is Hidden, a Versus opens nothing while one of them takes no part in Versus, and where somebody lives is left out while they do not say it.

### Everything else

- A Copy that was never made, was deleted or ended answers with the same 404 and words.
- Pages a link opens are sent `no-store` and `noindex`. Answers are `private, no-cache` with an ETag, so a browser asks each time, and the check runs before a 304.
- A person can make 30 Copies an hour and have 100. A Copy's body is at most 8 MB. One person's kept packs are at most 1 GB together, everyone's 50 GB. Reading is limited per address for questions nobody asked before.
- Its maker sees their Copies in Settings and deletes each. "Delete my data" deletes them all.

## Considered

- **Checking GitHub on each view.** It would know at once, but it spends an allowance for each visitor, fails when GitHub does, and would let anyone make the Site ask about any repository by opening links.
- **Writing every screen of every Window into a file**, as a Shared Report does. It is tens of megabytes for a large repository, holds first pages only, and is a second set of files for something the pack already holds.
- **Ending every Copy that mentions a closed repository.** Simple and safe, but one of a person's two hundred repositories turning private would break every link to their Profile.
- **Rewriting stored bodies when a repository closes.** Leaving it out while reading has the same effect at once and cannot half fail. The stored body of a Profile still holds the row, unreachable, until the Copy is deleted.
- **Bringing Copies back when a repository is public again.** Its owner closed it for a reason the Site cannot know.

## Consequences

- For a repository without the App, up to six hours can pass between turning private and the end of its Copies, unless somebody signed in looks it up first. Installing the App makes it immediate.
- An engine service that drops support for a pack format breaks the Copies kept in it. Drop a format only when no kept pack has it, or write those packs again first.
- Kept packs use storage that a Build no longer frees, up to the limits above.
- A new kind of thing to share says in `endsWhole` whether it is about its repositories, and puts each repository it names in a list entry.
- A new answer the engine service gives works in Copies without a change. A new answer the Site gathers outside the pack is missing from Copies until it is added to what `reportPart` keeps.
