# Deploying commitscape

commitscape's hosted side is three applications, a Postgres database and an
S3-compatible bucket, plus an optional static landing page. CI publishes the
three applications as Docker images, so your servers never build anything.
Every image reads every setting from its environment at run time, so the
same image runs on any server and under any container platform: Docker
Compose, Dokploy, Coolify, Kubernetes or another.

![Who talks to whom](./docs/diagrams/system.svg)

## How the parts fit together

| Part | What it does | Who reaches it |
|---|---|---|
| Site | The website, its API, Cards, Shared Reports, GitHub's webhooks and the MCP server, on port 3000 | Anyone, through your domain |
| Engine service | Answers the Site's questions about a repository from its pack, on port 4100 | The Site only, over a private network |
| Builder | Takes Builds from the queue, clones the repository, runs `commitscape build`, loads the Stored Index into Postgres and uploads the pack to the bucket | Nobody: it reaches out to Postgres, the bucket and GitHub |
| Postgres | Repositories, Stored Indexes, Builds, accounts, sign-ins and the Build queue (pg-boss) | The Site and the Builder, over a private network |
| Bucket | Packs, file text, pull request diffs, Cards and Shared Reports | The three applications |
| Landing page | The static page signed-out visitors land on, on a Cloudflare Worker | Anyone |

| Image | Tags |
|---|---|
| `ghcr.io/pixelactstudio/commitscape-site` | `main` (every merge), `latest` and `vX.Y.Z` (every release), `sha-<commit>` |
| `ghcr.io/pixelactstudio/commitscape-builder` | the same |
| `ghcr.io/pixelactstudio/commitscape-engine` | the same |

Use `latest` or a version tag to move on releases, or `main` to follow
every merge.

A Build goes like this. Someone opens a repository on the Site, or GitHub
reports a push. The Site queues a Build in Postgres. The Builder claims it,
clones or fetches the repository onto its volume, runs `commitscape build`,
copies the Stored Index's rows into Postgres and uploads a pack, the
repository's Index at that head, to the bucket. When the Site is next asked
about the repository, it finds the pack's key in Postgres and asks the
engine service, which fetches the pack from the bucket once and keeps it on
disk and in memory.

### Where each part runs

All of it can run on one server. Keep these rules wherever they run:

- **The engine service beside the Site, and Postgres beside both.** The
  Site asks the engine service for nearly every screen.
- **The Builder can run apart.** A Build's line pass takes every core it is
  allowed, and a cold clone takes disk and network. On a shared server
  `COMMITSCAPE_THREADS`, `ENGINE_NICE` and `ENGINE_MEMORY_MB` keep it from
  slowing pages down.
- **A private network between them.** Postgres and the engine service never
  need a public port. When the Builder runs on another server, reach
  Postgres over a private network (your provider's, WireGuard or
  Tailscale), never over the internet.
- **One Builder per database.** A second one stops at once (a Postgres
  advisory lock), so replace it stop-first, never with an overlapping
  update, and run one replica.

Sizing: the Builder needs about 4 GB of memory for repositories the size of
torvalds/linux (`ENGINE_MEMORY_MB` caps what its runs take at once, 1.2 GB
by default; a larger run goes alone) and a volume with room for the clones it
keeps (`DISK_BUDGET_GB`).
The Site needs about 700 MB with its caches, and the engine service up to
about 900 MB with the default `PACK_MEMORY_MB`.

## 1. The bucket

Create a private bucket on any S3-compatible store (Cloudflare R2, AWS S3,
MinIO, and others) and a key that can read and write it. Keep these four
values:

| Value | Variable |
|---|---|
| The store's endpoint, like `https://<account id>.r2.cloudflarestorage.com` | `S3_ENDPOINT` |
| The bucket's name | `S3_BUCKET` |
| The key's id | `S3_ACCESS_KEY_ID` |
| The key's secret | `S3_SECRET_ACCESS_KEY` |

For a store other than R2, set `S3_REGION`, and `S3_FORCE_PATH_STYLE=true`
when it needs path-style addresses (MinIO does). The bucket stays private,
with no public access: the Site serves what is in it through its own routes,
which check who may read what.

## 2. Postgres

Run Postgres 17 and create a database for commitscape. The Site and
the Builder use its connection URL as `DATABASE_URL`. Back it up on a
schedule: the bucket and this database hold everything the Site keeps.

Give both a direct connection, not one through a pooler that shares
connections between transactions, such as PgBouncer in transaction mode. The
Site keeps finished answers and drops one when Postgres announces that a row
behind it changed. Such a pooler loses those announcements, and an answer
could then be up to a minute old, even about who may read a repository.

Each repository's history is kept here as its Stored Index, for the lookups
SQL does well (Commits pages, branches, pull requests): about 30 MB for a
repository the size of facebook/react, indexes included
([ADR-0027](./docs/adr/0027-the-index-is-kept-in-postgres.md),
[ADR-0028](./docs/adr/0028-the-engine-service-answers-from-immutable-packs.md)).
A migration turns on the `btree_gin` extension when the database allows it,
for a faster lookup of a file's commits; without it the Site still works.
The Builder applies every migration when it starts.

## 3. The GitHub App

Signing in and private repositories go through a GitHub App. On GitHub,
open Settings, Developer settings, GitHub Apps, New GitHub App.

| Field | Value |
|---|---|
| Homepage URL | `https://example.com` |
| Callback URL | `https://example.com/api/auth/callback/github` |
| Expire user authorization tokens | On |
| Request user authorization (OAuth) during installation | Off |
| Setup URL | `https://example.com/me`, with "Redirect on update" on |
| Webhook URL | `https://example.com/api/github/webhooks` |
| Webhook secret | A random string: `GITHUB_WEBHOOK_SECRET` |
| Where can this GitHub App be installed? | Any account |

Repository permissions, all read-only: Metadata, Contents, Pull requests,
Issues. Add the account permission "Email addresses" (read-only) to store
people's real address; without it the Site stores their GitHub noreply
address.

Subscribe to these events. Each one costs nothing: GitHub sends it, the Site
asks GitHub nothing back, and only repositories the App is installed on send
them.

| Event | What the Site does |
|---|---|
| Installation, Installation repositories | Links or removes the repositories |
| Push | Rebuilds after a push to the default branch, at most every 30 minutes |
| Pull request, Pull request review | Keeps pull requests and reviews without reading them all again |
| Repository | Deleted: removes the Report. Made private or public: follows. Renamed or moved: follows on the next visit |
| Release | Reads the repository's facts again on the next visit |
| Star, Fork | Keeps the counts |
| Create, Delete | Records new and deleted branches and tags |

Every event also keeps the star, fork and issue counts it carries, and most
are recorded for the activity feed for 30 days. GitHub sends "GitHub App
authorization" on its own: when someone revokes the App, their stored tokens
are deleted.

### The Site's own token

The Site and the Builder read public data with a token they mint from one
installation of the App, renewed every hour, instead of a person's token.
Install the App on an account (or an organisation of your own) and choose
"Only select repositories" with public repositories only; then put that
installation's id, the number at the end of its settings page's address, in
`GITHUB_APP_INSTALLATION_ID`. If that installation can read any private
repository the Site refuses its token, logs why, and falls back to
`GITHUB_TOKEN`, so private data is never kept as public. The Builder also
fetches public repositories with it (in git's environment, never in an
address or a log), so its many small fetches of file versions count
against an account's limits rather than GitHub's anonymous ones.

Keep the App ID (`GITHUB_APP_ID`), the slug from `github.com/apps/<slug>`
(`GITHUB_APP_SLUG`), the Client ID (`GITHUB_APP_CLIENT_ID`), a new client
secret (`GITHUB_APP_CLIENT_SECRET`) and a new private key. Put the private
key in `GITHUB_APP_PRIVATE_KEY` as the PEM file's text in quotes, or as one
line from `base64 -w0 key.pem`.

Without the App nobody can sign in, and the Site shows only Cards and
Shared Reports.

## 4. The Builder

Run `ghcr.io/pixelactstudio/commitscape-builder` with a volume mounted at
`/work`. It keeps clones and the engine's caches between Builds, so the next
Build of a repository only fetches and reads what is new. A cold Build
clones twice at once (a quick clone without old file contents, and the full
clone), so leave room for both: several GB for a repository the size of
torvalds/linux.

Environment:

```sh
DATABASE_URL=postgres://…  # Postgres, over the private network
S3_ENDPOINT=https://<your S3-compatible endpoint>
S3_BUCKET=commitscape
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
GITHUB_APP_ID=...                # for private repositories, and the Site's own token
GITHUB_APP_PRIVATE_KEY="..."
GITHUB_APP_INSTALLATION_ID=...   # the Site's own installation, public repositories only
GITHUB_TOKEN=...                 # optional fallback: a token with no scopes, used when the installation's token is missing or refused
TOKEN_SECRET=...                 # the same as the Site's: openssl rand -hex 32
SENTRY_DSN=...                   # optional: errors, a trace per Build continued from the Site's request, logs, metrics, and cron monitors for the reaper and the disk sweep
POSTHOG_KEY=phc_...              # optional: Build events (started, quick published, done, failed)
```

`TOKEN_SECRET` unlocks the token a signed-in person lends to the Build they
asked for, and keys the code PostHog knows that person by (an HMAC of their
account id), so PostHog never sees the account itself. Without it Builds
use only the App's tokens, and their events are sent under the repository.

Optional, with their defaults:

| Variable | Default | What |
|---|---|---|
| `CONCURRENCY` | 1 | Builds at a time, for repositories under `LARGE_REPOSITORY_MB`. Their clones, GitHub reads and Postgres loads overlap; their runs of the engine share `ENGINE_MEMORY_MB` |
| `ENGINE_MEMORY_MB` | 1200 | Memory the runs of the engine, and git's clones, fetches and repacks, may take at once, across every Build and count of Surviving Lines: each run waits, in the order it asked, until its estimate fits beside the others (on linux a warm build about 230 MB, a cold one about 1.2 GB, everyone's Surviving Lines about 520, the standard screens about 290, the Atlas about 200, a fetch about 180, a whole clone about 1.8 GB; react's runs about 50 to 620); a run larger than this runs alone. |
| `BULK_COMMIT_FILES` | 50 | A commit changing more files than this is a Bulk Commit: left out of Churn, Ownership, Change Coupling and Lines Changed, and passed through by Surviving Lines. A lean clone fetches no file versions for commits changing more than twice as many paths |
| `COMMITSCAPE_THREADS` | every core, up to 16 | Threads one run of the engine may use |
| `ENGINE_NICE` | 10 | The engine runs at this lower priority (0 to 19), so git, the database and the Builder stay responsive |
| `LINES_BUDGET_SECONDS` | 120 | How long a Build's line pass may count Lines Changed, the Mainline first, newest first. Lines show once the Mainline's are counted; the commits left are counted by a quiet Build queued a minute later (three at most), and by the next Build |
| `MORE_LINES_BUDGET_SECONDS` | 600 | How long such a quiet Build may count, kept two minutes inside `TIME_LIMIT_SECONDS`: nobody waits for it, so it counts what is left in one go and publishes once |
| `PACK_FORMAT` | none | `2` to `6`: the pack format to write, whatever the engine service says. Set `2` while an engine service of the release before runs (a rollback), and unset it once the engine service is of this release |
| `ENGINE_URL` | none | Only where the Builder can reach the engine service (on one server, or over a private network): its address as the Site uses it. The Builder then asks its health answer which pack formats it reads, every five minutes, and writes the newest it also writes (format 2 for an engine service of the release before, which lists none) |
| `ATLAS_QUALITY` | 5 | The brotli quality `commitscape atlas` packs each pack's Universe Atlas with, 1 to 11. On linux, on four threads, 5 gives a 9.2 MB map (the whole Atlas: 1.5 s, 190 MB) and 11 a 7.9 MB one (17 s, 540 MB); brotli takes at most four threads for the map and four for the names, so more cores add no memory; the Atlas is made once per pack, in a process of its own that waits for its share of `ENGINE_MEMORY_MB` |
| `LARGE_REPOSITORY_MB` | 1500 | Repositories larger than this, by GitHub's size, are built in a lane of their own |
| `LARGE_CONCURRENCY` | 1 | Builds at a time in that lane |
| `MAX_REPOSITORY_MB` | none | Unset, every repository is cloned, however big; set, larger repositories are refused.. A full clone of a repository needs about its size in disk, and git about 2.2 GB of memory to receive one the size of torvalds/linux |
| `TIME_LIMIT_SECONDS` | 900 | How long one run of the binary may take on a Build's first attempt, the clone not included. One that runs out is queued again, each attempt given twice the time, four attempts in all |
| `CLONE_TIME_LIMIT_SECONDS` | 1800 | How long a clone or fetch may take on the first attempt, doubled with each attempt |
| `LOGINS_ASKED` | 300 | At most this many commit authors a Build asks GitHub for the login of, a hundred to a GraphQL request; each commit's answer is kept for a year, so a rebuild asks only for new ones |
| `DISK_BUDGET_GB` | 20 | Past this, the least recently built clones in `/work/repos` are deleted. A repository whose lines and Surviving Lines are all counted keeps a lean clone (blobless, no files written out: linux 2.4 GB, react 62 MB) instead of a full one (6.6 GB, 1.1 GB) |
| `CACHE_BUDGET_GB` | 5 | Past this, the least recently used caches in `/work/caches` are deleted. A cache holds what a Build read of a repository's history (linux: about 240 MB, react: 11 MB) and lives apart from its clone, so deleting a clone never makes the next Build read the history again |
| `STATE_KEY` | unset | A secret of 32 characters or more that only the Builder holds. Set, every public repository's Repo State (its engine cache) is also kept in the bucket under `state/`, sealed with a key made from it (AES-256-GCM, zstd), uploading only the chunks the bucket does not hold yet; a Build whose disk lost the State brings it back instead of reading the whole history again. Unset, States live on the disk only, as before. Keep it: a new key makes every State in the bucket unreadable, and those Builds start clean |
| `STATE_DISK_DAYS` | 7 | With `STATE_KEY` set, a State unused for this many days leaves the disk even within `CACHE_BUDGET_GB` (the bucket still holds it) |
| `STATE_KEEP_DAYS` | 180 | With `STATE_KEY` set, a State no Build has used for this many days is deleted from the bucket, checked once a day |
| `SURVIVING_BUDGET_SECONDS` | 60 | How long one count of everyone's Surviving Lines may spend working out the head's Ownership of lines at first. A count past it keeps what it did and is queued again with twice the budget, up to four hours, going on from there. Each new Report queues one, after its full publish |
| `PULLS_TIME_LIMIT_SECONDS` | 1800 | How long one read of a repository's pull requests may take; a first read past it goes on from where it stopped a minute later |
| `GIT_DATA` | true | Once a Build's clone holds its file versions, read the repository's branches, files and pull requests from it with git, beside the line pass, for the Code, Branches and Pull requests screens. They cost no GitHub request; each step fails on its own and leaves the Report published |
| `GIT_TIME_LIMIT_SECONDS` | 300 | How long all of it may take; branches get up to a fifth, files up to four fifths of what is left, pull requests the rest. A Build's job limit grows by this |
| `GIT_BRANCHES_MAX`, `GIT_TAGS_MAX`, `GIT_BRANCH_DETAILS` | 300, 200, 120 | Branches kept (newest tips first), tags kept besides every tag named like a version, and unmerged branches whose commits and files against their parent are kept |
| `GIT_FILE_MAX_KB` | 256 | A text file over this is listed but its text is not shown |
| `GIT_WARM_FILES`, `GIT_REPO_MAX_MB` | 500, 48 | For a private repository only: the files whose text is uploaded ahead (READMEs, then the files changed most often), up to this many and this much in all. The Site reads any other file's text from GitHub the first time someone opens it and keeps it in the bucket; a public repository's comes from raw.githubusercontent.com, which spends no API allowance, so none is uploaded |
| `GIT_PULLS_OPEN_MAX`, `GIT_PULLS_OTHER_MAX`, `GIT_PULL_DIFF_KB`, `GIT_PULLS_MAX_MB` | 150, 100, 200, 40 | Open pull requests kept, the most recently updated others, each one's diff, and all diffs of a repository |
| `SEED_LANGUAGES`, `SEED_PER_LANGUAGE`, `SEED_BUDGET` | 9 languages, 10, 50 | The nightly seed Builds: the most starred repositories in each language, and how many to queue in a night |
| `GITHUB_API` | https://api.github.com | GitHub's API, for a fake one in tests |
| `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` | production, 1 | Sentry's environment, and the share of Builds traced |
| `POSTHOG_HOST` | https://us.i.posthog.com | Where PostHog events go |

The image sets `WORK_DIR=/work`, `MIGRATIONS_DIR` and `COMMITSCAPE_BIN`
itself. Start it: it applies the database migrations, then logs
`builder working`.

Run two jobs on a schedule, in the Builder's image with the same
environment:

| Cron | Command | What it does |
|---|---|---|
| `*/15 * * * *` | `node builder.mjs cleanup` | Deletes expired Shared Reports, old rate-limit counts, expired GitHub answers, ended sessions, and Connected Repositories' Reports unseen for 30 days |
| `0 3 * * *` | `node builder.mjs seed` | Queues the night's seed Builds: a seed whose Report is whole is queued only when its head moved and someone viewed it since its last Build, or when its Report is a week old |

`node builder.mjs rebuild` queues a Build, at the lowest priority, for every
repository whose live Stored Index has no pack, or was made by a Builder of
an earlier release. Run it once when a release's notes say so.

## 5. The engine service

Run `ghcr.io/pixelactstudio/commitscape-engine` on the Site's private
network, with no public port, and a volume mounted at `/data/packs`: the
packs it fetches from the bucket are kept there, so a restart does not fetch
them again. Only the Site asks it anything, on port 4100, with a shared
token.

Environment:

```sh
ENGINE_TOKEN=...                 # openssl rand -hex 32; the Site sends the same
S3_ENDPOINT=https://<your S3-compatible endpoint>
S3_BUCKET=commitscape
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
SENTRY_DSN=...                   # optional: its errors, and a transaction per request in the trace of the Site's request
```

Optional, with their defaults:

| Variable | Default | What |
|---|---|---|
| `PACK_DISK_GB` | 10 | Packs kept on the volume; past this, the least recently used are deleted. Fractions are allowed. A pack is kept unpacked, its columns laid out to be read in place, about 2.6 times its size in the bucket (linux: 107 MB there, 275 MB unpacked) |
| `PACK_MEMORY_MB` | 512 | Packs kept open in memory, the least recently used first to go; the newest always stays. A pack counts with what it keeps on the heap and what its answers work out once and share, as if every answer had been asked (linux: about 370 MB, rust-lang/rust: 145 MB, facebook/react: 24 MB), but not with the columns read in place from the volume. Raise it for a Site with many repositories that size. Answers are kept besides, up to 128 MB |
| `COMMITSCAPE_THREADS` | every core, up to 16 | Threads working out answers, and answers worked out at once |
| `PORT` | 4100 | The port it listens on |
| `PACK_DIR` | `/data/packs` | Where packs are kept on disk |
| `S3_REGION`, `S3_FORCE_PATH_STYLE` | auto, false | For an S3 store other than R2 |
| `PACK_SOURCE` | `s3` | `dir:<path>` copies packs from a folder instead, for development |
| `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` | production, 1 | Sentry's environment, and the share of requests traced |
| `RUST_LOG` | info | How much it logs, to stderr |

The image has a health check (`commitscape-engine health`, which asks
`/healthz`). Start it before the Site: the Site does not start without
`ENGINE_URL` and `ENGINE_TOKEN`. Each time it starts it writes
`engine/formats.json` to the bucket, with the pack formats it reads, so a
Builder that cannot reach it writes a format it reads; its key needs write
access for that.

## 6. The Site

Run `ghcr.io/pixelactstudio/commitscape-site` and put your domain in front
of its port 3000, with HTTPS.

Environment:

```sh
DATABASE_URL=postgres://…
S3_ENDPOINT=https://<your S3-compatible endpoint>
S3_BUCKET=commitscape
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
ENGINE_URL=http://engine:4100  # the engine service, over the private network
ENGINE_TOKEN=...                 # the engine's
BETTER_AUTH_URL=https://example.com
BETTER_AUTH_SECRET=...           # openssl rand -hex 32
GITHUB_APP_ID=...
GITHUB_APP_SLUG=...
GITHUB_APP_CLIENT_ID=...
GITHUB_APP_CLIENT_SECRET=...
GITHUB_APP_PRIVATE_KEY="..."
GITHUB_WEBHOOK_SECRET=...
GITHUB_APP_INSTALLATION_ID=...   # the same installation as the Builder's
GITHUB_TOKEN=...                 # optional fallback for the installation's token: a token with no scopes
TOKEN_SECRET=...                 # openssl rand -hex 32, the same on the Builder
MCP_TOKEN=...                    # optional, 32 characters or more: turns on /mcp for clients that send it
SENTRY_DSN=...                   # optional: the server's errors and traces
```

`TOKEN_SECRET` seals the token a signed-in person lends to the Build they
asked for, and keys the code PostHog counts them under; without it, the
Site's PostHog events carry a fresh id each time. `MCP_TOKEN` unset, `/mcp`
answers 404; set, it answers only requests that send
`authorization: Bearer <MCP_TOKEN>`, and only reads.

Browser settings are read at run time too, and the server writes them into
the page:

```sh
PUBLIC_LANDING_URL=https://example.org   # optional: where / sends people who are signed out; else to /sign-in
PUBLIC_SENTRY_DSN=...                    # optional: the browser's errors
PUBLIC_POSTHOG_KEY=phc_...               # optional: usage data from the browser, the server and the command
PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
```

What is collected, from whom, is `packages/data/src/analytics.ts`, shared with the landing page:
each feature, and for each region of countries what runs before the visitor
chooses (`before`) and what Only basic and Allow all turn on. The privacy
page is drawn from it. The browser sends PostHog's events to the Site's own
`/ingest`, which passes them on to `PUBLIC_POSTHOG_HOST` without cookies or
sign-in, and with as much of the visitor's address as their level allows:
all of it at Allow all, the first three parts at basic. A browser that sends
`DNT` or `Sec-GPC` starts at basic. The region comes from Cloudflare's
`cf-ipcountry`; without it, a visitor is in the region that asks first.

In PostHog's project settings, turn on cookieless server hash mode (basic
counting is dropped without it), session replay with canvas recording
and network capture (no console logs), heatmaps, Web Vitals, and set recordings
to be kept for 30 days, as the privacy page says. Turn exception
autocapture off: Sentry has errors.

```sh
POSTHOG_PERSONAL_API_KEY=phx_...         # optional, with person:write: "Delete my data" also deletes the person in PostHog
POSTHOG_PROJECT_ID=...                   # the project the key deletes in
```

The privacy page says "Delete my data" deletes what PostHog holds about the
person, so set both wherever `PUBLIC_POSTHOG_KEY` is set.

Optional, with their defaults:

| Variable | Default | What |
|---|---|---|
| `CLIENT_IP_HEADER` | `x-forwarded-for` | Where the visitor's address is read from, for rate limits and PostHog, when there is no `cf-connecting-ip` |
| `SITE_PROCESSES` | 1 | How many processes share the port. One uses about one CPU core; each opens up to 10 connections to Postgres and two that listen, and keeps its own finished answers in memory |
| `COUNTRY_HEADER` | `cf-ipcountry` | Where the visitor's country is read from, for their analytics region |
| `S3_REGION`, `S3_FORCE_PATH_STYLE` | auto, false | For an S3 store other than R2 |
| `GITHUB_API` | https://api.github.com | GitHub's API, for a fake one in tests |
| `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` | production, 0.1 | Sentry's environment, and the share of requests traced |

Every page needs a signed-in person, except the sign-in page, `/privacy`,
Shared Reports and shared Proof of Work; Cards, the webhooks, `/api/health`,
`/api/telemetry` (the command's usage counts) and `/ingest` answer anyone.

The image has a health check on `/api/health`. For updates without
downtime, start the new container before the old one stops.

## 7. Releases and upgrades

Deploy a new release in this order: the engine service, the Builder, then
the Site. The engine service goes first because it reads every pack format
a Builder of the same or an earlier release writes. The Builder applies the
release's migrations when it starts, and the Site needs them.

To deploy on every release, the Docker images workflow can call a deploy
webhook for each application after it pushes `latest`, in that order. Set
the webhook addresses as this repository's secrets `DOKPLOY_ENGINE_WEBHOOK`,
`DOKPLOY_BUILDER_WEBHOOK` and `DOKPLOY_SITE_WEBHOOK` (any address that
redeploys on a POST works); an application whose secret is not set is
skipped.

## 8. The landing page (optional)

`apps/landing` is drawn to static HTML at build time and served by a small
Cloudflare Worker (`apps/landing/wrangler.jsonc`, `apps/landing/worker/`):
every file comes straight from the Worker's static assets, and the Worker
runs only for the page itself, to write in the visitor's analytics region
and choice, and for `/ingest/*`, which passes PostHog's requests on the
same way the Site's `/ingest` does. Without `POSTHOG_KEY` it serves the
page as it is.

Create it from this repository (Workers & Pages, Create, Import a
repository), with Workers Builds:

| Setting | Value |
|---|---|
| Project name | `commitscape-landing`, the `name` in `wrangler.jsonc` |
| Production branch | `main` |
| Build command | `pnpm install --frozen-lockfile --filter @commitscape/landing... && pnpm --filter @commitscape/landing build` |
| Deploy command | `pnpm --filter @commitscape/landing exec wrangler deploy` |
| Path (root directory) | `/`, the repository's root |
| Build watch paths, include | `apps/landing/*`, `packages/ui/*`, `packages/data/*`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` |

Build variables:

| Variable | Value |
|---|---|
| `NODE_VERSION` | `26` |
| `PNPM_VERSION` | `12.27.0` |
| `SKIP_DEPENDENCY_INSTALL` | `1`, so the build leaves the install to the build command |
| `PUBLIC_APP_URL` | The Site's address, like `https://example.com`: where "Sign in", "Open the app", the lookup, the examples and the hero's Cards go |
| `PUBLIC_LANDING_URL` | The page's own address, like `https://example.org`: its canonical link, Open Graph image, `robots.txt` and sitemap |

Both `PUBLIC_*` values default to the project's own addresses and are read
at build time, so after changing one, retry the latest build.

The Worker's own variables (Settings, Variables and Secrets; `keep_vars`
keeps them across deploys):

| Variable | Value |
|---|---|
| `POSTHOG_KEY` | The same project key as the Site's `PUBLIC_POSTHOG_KEY`; unset, the page sends nothing |
| `POSTHOG_HOST` | Optional, `https://us.i.posthog.com` by default |

In the Worker's Settings, Domains & Routes, add the page's address as a
custom domain. Then set the Site's `PUBLIC_LANDING_URL` to it: signed-out
visitors to the Site's `/` go there, and a visitor's analytics choice is
kept for both when they share a parent domain (`commitscape.com` and
`app.commitscape.com`). `apps/landing/public/og.png` is the preview image
shared links show; for your own address, save the Site's
`https://example.com/api/cards/site/preview.png` over it.

## 9. Cloudflare in front of the Site (optional)

Optional, and free. With the domain's DNS on Cloudflare and the Site's
record proxied, the Site reads the visitor's address from
`cf-connecting-ip`. Useful settings on the free plan:

- **Cache rules** for `/api/cards/*` and `/api/work/s/*` (shared Proof of
  Work files): eligible for cache, edge TTL from the origin's
  `cache-control`. Cards say how long they keep; Shared Reports answer
  `no-store` and are never cached.
- **Block AI bots**, under Security, Settings.
- **Bot Fight Mode** cannot be skipped for a path on the free plan; if you
  turn it on, check that README Cards still load, since GitHub fetches them
  through its image proxy.

## Check it

1. Open `https://example.com/` signed out: it sends you to the landing page,
   or to `/sign-in` without one. Sign in with GitHub.
2. Open `https://example.com/gh/BurntSushi/ripgrep`. GitHub's facts show at
   once and the Report follows within a minute; the Builder's logs show the
   Build, and the Code window and Universe answer once it is done.
3. In any repository, run
   `COMMITSCAPE_SITE=https://example.com npx commitscape share --yes` and
   open the link it prints in a browser where you are signed out.
4. Install the App on a private repository and open it from `/me`.
5. With `MCP_TOKEN` set, point an MCP client at `https://example.com/mcp`
   with that token and call `lookup_repository`.

To have `commitscape share` upload to your Site without `COMMITSCAPE_SITE`,
set `DEFAULT_SITE` in `crates/commitscape/src/share.rs` before building the
CLI.
