**English** · [简体中文](./docs/readme/README.zh-CN.md) · [日本語](./docs/readme/README.ja.md) · [한국어](./docs/readme/README.ko.md) · [Español](./docs/readme/README.es.md) · [Português](./docs/readme/README.pt-BR.md) · [Deutsch](./docs/readme/README.de.md) · [Français](./docs/readme/README.fr.md) · [हिन्दी](./docs/readme/README.hi.md)

<div align="center">
  <img src="./.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>Repository analytics from git history: what happened, who built it, and where the code is fragile.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker images" />
  </a>
  <a href="#license">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT or Apache-2.0 license" />
  </a>
</p>

commitscape reads a repository's whole history and turns it into a Report:
activity over time, the people who did the work and whether they are still
around, who owns each folder, the Hotspots where change and size meet, files
that always change together, Knowledge Islands, releases and dependencies.
Every number says what it counts, and none is a guess. It reads the history
of a large repository in seconds, from git's own data.

![commitscape's own Report, drawn by commitscape](.github/commitscape-card.svg)

There are three ways to use it:

1. **In your terminal.** Run `npx commitscape` in any git repository for a
   private link to its Report, or ask one question: `commitscape risk`,
   `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **On the Site.** Sign in with GitHub and open any public repository, or
   choose your own, private ones included, through commitscape's read-only
   GitHub App.
3. **In GitHub Actions.** Review notes on every pull request, release notes
   on every release, an issue for risky dependencies, and Cards for a
   README, from the [actions](./actions) in this repository.

The project is in early development. The CLI and the Site work end to end.

## Getting started

```sh
npx commitscape
```

```text
This uploads my-project's Report to https://app.commitscape.com.
  It holds file paths, people's names and GitHub logins, and commit subjects. No email addresses.
  It is locked with a key only the link holds, so the Site cannot read it.
  The link works for 4 hours.
Upload it? [Y/n]
https://app.commitscape.com/s/k3f9q2x7#0dbf…
```

The history is read on your machine. The Report is uploaded only after you
say yes (Enter means yes), locked with a key only the link holds, and the
link opens in your browser. `--no-open` prints the link without opening a
browser, `--yes` uploads without asking, and `--expires 12` keeps the link
up for 12 hours. `commitscape share --list` lists the links this machine
made and `--delete <link>` takes one down.

## Install

| How | Command |
|---|---|
| npm | `npx commitscape`, `pnpm dlx commitscape`, or `npm install -g commitscape` |
| Homebrew | `brew install pixelactstudio/commitscape/commitscape` |
| winget | `winget install DevTalan.Commitscape` |
| Scoop | `scoop bucket add pixelactstudio https://github.com/pixelactstudio/scoop-bucket`, then `scoop install commitscape` |
| Arch (AUR) | `yay -S commitscape-bin` |
| Debian, Ubuntu | the `.deb` from the [latest release](https://github.com/pixelactstudio/commitscape/releases/latest): `sudo apt install ./commitscape_*_amd64.deb` |
| Fedora, RHEL | the `.rpm` from the latest release: `sudo dnf install ./commitscape-*.x86_64.rpm` |
| Cargo | `cargo install commitscape` |
| Nix | `nix run github:pixelactstudio/commitscape` |
| A binary | the archive for your platform from the latest release |

Prebuilt binaries cover Linux on x64 and ARM (glibc or musl), macOS on
Intel and Apple silicon, and Windows on x64. The npm package installs only
your platform's binary, runs nothing at install time, and needs no Node
once it runs.

## Commands

| Command | What it does |
|---|---|
| `commitscape [path]` | The same as `commitscape share` |
| `commitscape share [path]` | A locked link to this repository's Report, for any browser; `--list` and `--delete <link>` manage them |
| `commitscape risk [path] --window 1y` | Where the code is fragile and who can deal with it: a summary, Hotspots, files that change together, code whose owners left, Knowledge Islands |
| `commitscape releases [path]` | Every release of a tag family and channel with its Release range, size, people and the release rhythm |
| `commitscape release-notes [path] --tag v2.1.0` | Release notes for a version tag, or `--tag HEAD` before tagging: its commits by Commit Kind and a thank-you to its people, first-time contributors welcomed |
| `commitscape review --base main --head <branch>` | Notes for a pull request: suggested reviewers, the Hotspots it touches and files that usually change with it but were left out |
| `commitscape deps [path] --flagged` | Every direct dependency in the manifests at HEAD with its latest release, its repository's last commit, Maintainers and Bus Factor, and a status: retired, abandoned, one person, quiet, healthy or unknown |
| `commitscape health [path]` | Whether a project is alive and whether it depends on one person, from a path, a GitHub URL or `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 2 to 4 repositories side by side: Status, Maintainers, Bus Factor, releases, response times, code age, who does the work and 24 months of activity |
| `commitscape org <folder>` | One row per repository of a folder, a list (`--repos owner/a,owner/b`) or a GitHub organisation or user (`--owner <login>`): Status, Maintainers, Bus Factor, commits in 90 days and the last commit |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | A CODEOWNERS file from who made the commits under each folder; `--check` exits 1 when the file there is out of date |
| `commitscape surviving [path] --person <id>` | A person's Surviving Lines: the lines at the head that blame gives them, reformats passed through |
| `commitscape get <answer> [path]` | Any answer the Site gives, as the same JSON, from a local repository: `get /api/risk?rank=complexity`, `get releases`; `get list` names them all |

Every command prints with `--format table`, `json` or `markdown`; `--json` is
short for `--format json`. `compare` and `org` also give a link with
`--share`. `--help` on any command lists every option.

## GitHub Actions

| Action | What it does |
|---|---|
| [review](./actions/review) | Comments review notes on every pull request: reviewers, Hotspots, files left out |
| [release](./actions/release) | Adds release notes to every published release |
| [deps](./actions/deps) | Keeps one issue listing the dependencies that are retired, abandoned or in one person's hands |
| [card](./actions/card) | Keeps Cards from the Site in your repository, up to date on a schedule |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## On the Site

- **Any public GitHub repository.** Go to `/gh/<owner>/<name>`. GitHub's
  facts show at once, and the Report follows when its history is read:
  seconds for most repositories. Lines Changed follow, the default branch's
  first.
- **Your own repositories.** Choose repositories through commitscape's
  GitHub App, which can only read. A private repository's Report is shown
  only to people GitHub says can see it.
- **An API and MCP.** Every screen's answer is JSON under `/api`, and
  `/mcp` lets an MCP client look up a repository and read its Report.
- **Open to anyone.** Cards and Shared Reports. Every other page asks you
  to sign in with GitHub, so what you open is read with your own GitHub
  allowance.

`/privacy` on the Site says what it keeps, where, for how long, and who can
read it.

## Privacy

On your machine, commitscape sends a repository nowhere until you say yes:

- `share` (and a bare `commitscape`) uploads the Report encrypted with
  AES-256-GCM. The key is only in the link, after the `#`, which browsers
  never send, so the Site stores what it cannot read. No email address is
  ever included.
- `health`, `compare`, `org` and `deps` ask GitHub or a package registry
  about the projects they are given; `deps --offline` asks nobody.
- Each run of `share`, `health` or `surviving` sends one anonymous usage
  count to the Site: the command, how long it took, how it ended, the version and your platform,
  under a random id. Never a path or anything from a repository.
  `COMMITSCAPE_TELEMETRY=0` or `DO_NOT_TRACK=1` turns it off.
- No update checks, and nothing runs at install time.

On the Site, no email address leaves the Builder: the packs the engine
service answers from hold none.

## How it is built

One Rust engine reads git history, in the CLI on your machine and in the
Builder for the Site. The Site never runs git.

![Who talks to whom: the Site, the engine service, the Builder, Postgres, R2 and GitHub](./docs/diagrams/system.svg)

- **The Site** (TanStack Start on Node) draws every page on the server. It
  keeps rows and the Build queue in Postgres and files in R2, and asks the
  engine service for anything that needs a pass over a repository's
  history.
- **The engine service** (Rust, `apps/engine`) answers from packs: each is a
  repository's Index at one head, written by a Build and never changed. It
  fetches a pack from R2 once and keeps it on disk and in memory, so any
  Window of any repository takes milliseconds.
- **The Builder** takes Builds from the queue, clones the repository and
  runs `commitscape build`.
- **The landing page** is static, on Cloudflare Workers, apart from the Site.

![A Build: the first Report, then Lines Changed, the Mainline first](./docs/diagrams/build.svg)

A cold Build runs two phases at once. A clone without old file contents
gives the first Report in seconds; the old file contents are then fetched
into it, and the second phase, sharing the same engine cache, counts Lines
Changed: the Mainline first, newest first, within a time budget, with quiet
Builds after it for what is left. Each phase copies
its rows into the Stored Index in Postgres and uploads a new pack, and the
engine service fetches that pack at the first question about it.

![A page view: where the answers come from, and what is kept](./docs/diagrams/read.svg)

A page's loader reads the pack's key from Postgres, asks the engine service
with it, and reads rows (Commits pages, branches, pull requests) from
Postgres and stored files (file text, Cards) from R2.

| Folder | What |
|---|---|
| `crates/` | Rust: the engine that reads git, the metrics, the Report and the CLI |
| `apps/site/` | The Site: TanStack Start on Node, server-rendered, with Better Auth |
| `apps/engine/` | The engine service: answers the Site's questions from packs (axum, tokio) |
| `apps/builder/` | The Builder: takes Builds from a Postgres queue, clones the repository, runs `commitscape build`, loads the Stored Index into Postgres and uploads the pack to R2 |
| `apps/landing/` | The landing page: static HTML drawn at build time, for Cloudflare Workers |
| `apps/docs/` | The docs: Fumadocs on TanStack Start, prerendered to static files |
| `packages/server/` | The database schema and migrations, R2 storage, the queue and the Stored Index loader |
| `packages/ui/` | Every screen and chart the Site shows |
| `packages/data/` | The Report's types, generated from Rust, and the Data Sources |
| `tooling/` | The shared configs: TypeScript, Vite and Vitest, lint and format |
| `actions/` | The GitHub Actions |
| `xtask/` | Repository tasks: fixtures, benchmarks, the npm packages, layering checks |

- [Domain language](./CONTEXT.md)
- [Architecture decisions](./docs/adr)
- [Deploying](./DEPLOY.md)

## Self-hosting

The Site, the engine service and the Builder are published as Docker images
on every merge and every release. [DEPLOY.md](./DEPLOY.md) explains how the
parts fit together and how to run them with Postgres and an S3-compatible
bucket.

## Development

Requirements: Rust (stable), Node.js 26, pnpm 12 and Docker.

```sh
git clone git@github.com:pixelactstudio/commitscape.git
cd commitscape
pnpm install
pnpm services
cargo xtask fixtures --force
cargo build --release -p commitscape
cp apps/site/.env.example apps/site/.env
cp apps/builder/.env.example apps/builder/.env
cp apps/engine/.env.example apps/engine/.env
pnpm dev:engine
pnpm dev:builder
pnpm dev:site
```

`pnpm services` starts Postgres and an S3 stand-in in Docker. Set
`BETTER_AUTH_SECRET` in `apps/site/.env` (`openssl rand -hex 32`). The Site
runs at [http://localhost:3100](http://localhost:3100), the engine service
on port 4100, `pnpm dev:landing` draws the landing page at
[http://localhost:3200](http://localhost:3200), and `pnpm dev:docs` serves
the docs at [http://localhost:3300](http://localhost:3300). GitHub sign-in, Sentry and
PostHog stay off while their keys are empty.

Turborepo runs every task. Each app and package builds and tests with
Vite+ (`vp build`, `vp test`), and lint and format run once over the whole
repository from the root `vite.config.ts`. Shared configs live in
`tooling/`.

| Command | Purpose |
|---|---|
| `pnpm check` | Typecheck, lint, format check, test and build every TypeScript package |
| `pnpm lint`, `pnpm format:fix` | Oxlint and Oxfmt over the whole repository |
| `pnpm e2e` | The Site, the engine service and the Builder end to end in Chromium, with accessibility checks |
| `pnpm db:generate` | Write the migration for a schema change |
| `cargo test --workspace` | Every Rust test, the engine service's golden answers included |
| `cargo clippy --workspace --all-targets -- -D warnings` | Rust lints |
| `cargo xtask check-layering` | Check that the crates depend on each other only as designed |
| `cargo xtask bench` | Timings on large repositories |

CI runs every check on each pull request. Its "generated files" job writes
the lockfile, the formatting, the generated types and the migrations again,
and fails when they differ from the commit; its `regenerated` artifact is a
patch to `git apply`. Renovate keeps the dependencies current.

## Stack

- Rust, gix and imara-diff; axum and tokio for the engine service
- TanStack Start, React 19 and TypeScript
- Astryx and Tailwind CSS
- PostgreSQL, Drizzle ORM, pg-boss and S3-compatible storage (Cloudflare R2)
- Better Auth, PostHog and Sentry
- Turborepo and Vite+ (Vite, Vitest, Oxlint, Oxfmt), Playwright

## Commit workflow

Commits and pull request titles use
[Conventional Commits](https://www.conventionalcommits.org/).
release-please builds the version numbers, the changelog and the releases
from them:

```text
feat: count lines changed per person
fix: keep the Window when opening a file
chore: update dependencies
```

## License

commitscape is open-source software, licensed under either the
[MIT License](./LICENSE-MIT) or the [Apache License 2.0](./LICENSE-APACHE),
at your option. Copyright 2026 Dev Talan.

An open-source project by [Pixelact Studio](https://pixelactstudio.com).
