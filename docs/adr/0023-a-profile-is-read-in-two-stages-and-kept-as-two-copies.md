# A Profile is read in two stages and kept as two copies

A Profile is read from GitHub's GraphQL API in two stages: the person and their yearly totals first, then their pull requests. Each stage is stored as soon as it is read. Postgres keeps two copies per login: the public one, which anyone sees, and the person's own, which only they see.

## Status

accepted (2026-10-04, Phase 33), amended 2026-12-25: a page never waits for GitHub, and each year is one request. Builds on ADR-0020.

## Context

Reading a busy person's pull requests takes GitHub tens of seconds: gaearon's 3,569 take about 35 s through search, however the requests are split, because GitHub answers concurrent searches slowly. The person, their year totals, calendar and languages take 3 to 9 s. Nobody should wait 35 s for a tile that needs 3.

ADR-0020 also says private work is named only to its person, and a signed-in viewer's own token reads for them, so what a token can see differs from viewer to viewer.

## Decision

- **Stage one** asks for the person (`repositoryOwner`) and every year's `contributionsCollection`, one request a year, all at once; a year GitHub does not answer in time is asked for in halves. Two years in one request ran into GitHub's ten-second limit for busy people, and were then asked for again. It gives the identity, totals, calendar, streaks, languages, and each repository's commits, reviews and opened pull requests, with how many pull requests they opened and merged in the last year. It is stored at once with GitHub's raw answers, so stage two never asks for them again. Of a private repository a token could see, the public copy keeps nothing, in the raw answers either.
- **Stage two** searches the person's pull requests. It first asks GitHub how many there are in each quarter, sixteen quarters a request, and from that plans ranges of at most 100 that need one page each, up to the newest 4,000 pull requests; one request reads who reviewed their newest 100, and the commits of each month are read here too. It adds lines merged, time to merge, merged pull requests per repository, and partners.
- **The page waits for neither.** The hero comes from the stored identity (or one request) and the page ends there. What the Site has stored is answered at once and says whether more is being read; the browser asks again until it is not. A server function never holds a request open for GitHub: the reading goes on once in the background and whoever comes meanwhile joins it.
- **A token's requests take turns.** At most sixteen run at once for one token, and those of stage two go behind those a visitor is looking at. When GitHub asks to slow down, a background read goes on a minute later; the page says it is still being read.
- **What was worked out of a stored row is kept in memory by that row's version**, so a second view neither asks GitHub nor reads the row again. A window of the last year, and what a person merged last, are kept with the answer they were made from. A person GitHub does not know, or a token it refuses, is remembered for a short while only.
- **Two copies.** `profiles(login, scope)`: `public`, which any token may refresh and which counts public work only: what GitHub counts of private repositories for that token is taken off its totals, days and streaks, and nothing in it names one; and `self`, read with the person's own token and shown only to them. Both are read again after a day.
- **Bots** (link previews, crawlers) get the whole page at once, which TanStack Start does by itself.

## Consequences

- A cold Profile's page is there in under a second, and its tiles, then its pull requests, arrive in it as GitHub answers. A warm one is drawn whole, with no request to GitHub.
- An organisation's page follows the same rule: its repositories are read once in the background, a few at a time in small batches, and the page says how far that is.
- GitHub counts the contributions a token can see, so a public copy read with a token that sees private work costs one more request for each year holding any, to take that work off. A year with contributions to more than 100 private repositories is taken off for those 100 only, as GitHub lists no more. The number of private contributions GitHub shows everyone, when its person chose to, is kept.
- Pull requests beyond 4,000, or beyond 1,000 in one day, are not read; the page says how many were.
