# commitscape

@AGENTS.md

Repository analytics: a Rust CLI that reads a git repository's history,
and a website that shows any GitHub repository's Report. `CONTEXT.md` defines the words this code
uses (Report, Build, Window, Pack); use them.

## Layout

| Folder | What |
|---|---|
| `crates/` | Rust: the engine, the metrics, the Report, the CLI |
| `apps/site/` | The Site: TanStack Start on Node (Nitro), Postgres, R2, the engine service |
| `apps/engine/` | The engine service (Rust, axum): answers the Site's questions from packs in R2 |
| `apps/builder/` | The Builder: takes Builds from the pg-boss queue and runs `commitscape build` |
| `apps/landing/` | The landing page: static HTML drawn at build time, for Cloudflare Workers |
| `apps/docs/` | The docs: Fumadocs on TanStack Start, prerendered to static files. Pages are MDX in `apps/docs/content/docs/`; see `apps/docs/AGENTS.md` |
| `packages/server/` | Drizzle schema and migrations, R2, the queue, the Stored Index loader. Used by the Site and the Builder |
| `packages/ui/` | Every screen and chart the Site shows a Report with |
| `packages/data/` | The Report's types (`types.ts` is generated from Rust) and the Data Sources |
| `tooling/` | The shared configs: TypeScript, Vite and Vitest, lint and format. Every app's and package's config imports from here |

## Commands

```sh
pnpm services                  # Postgres and an S3 stand-in (s3mock) in Docker
pnpm dev:site                  # the Site on :3100, from apps/site/.env
pnpm dev:engine                # the engine service on :4100, from apps/engine/.env
pnpm dev:builder               # the Builder, from apps/builder/.env
pnpm dev:landing               # the landing page on :3200
pnpm dev:docs                  # the docs on :3300
pnpm check                     # typecheck, lint, format check, test and build every package
pnpm lint                      # Oxlint over the whole repository (vp lint)
pnpm format:fix                # Oxfmt over the whole repository (vp fmt)
pnpm e2e                       # the Site end to end (needs both release binaries and fixtures)
cargo test --workspace         # every Rust test (needs `cargo xtask fixtures --force` once)
cargo clippy --workspace --all-targets -- -D warnings
```

Turborepo runs every task; each app and package runs Vite+ (`vp dev`,
`vp build`, `vp test`) under it. Lint and format are root tasks that read
the root `vite.config.ts`. A config change goes in `tooling/`, never in a
package's own config file.

Nothing runs locally: no installs, checks, lint, type checks, tests or
builds. CI runs all of them, and its "generated files" job writes the
lockfile, the formatting, the generated types and the migrations: download
its `regenerated` artifact and `git apply` it.

Set `TEST_DATABASE_URL=postgres://commitscape:commitscape@localhost:5434/commitscape`
and `TEST_S3_ENDPOINT=http://localhost:9100` to run `packages/server`'s tests
against the real services. Without them those tests are skipped.

## Database and migrations

- The schema is `packages/server/src/db/schema.ts`. Change it there, then
  run `pnpm db:generate` to write the migration.
- Never edit a generated migration or add comments to one.
- SQL that Drizzle cannot generate goes in a custom migration: run
  `pnpm db:custom`, which writes an empty migration file, and write the SQL
  in that file.
- Prefer Drizzle's query builder. Raw SQL is allowed where it is the better
  tool (`sql` fragments, `db.execute(sql\`…\`)`, bulk loads with `COPY`),
  always with parameters, never by pasting values into the string.
- The Builder applies migrations when it starts (`node builder.mjs work`).

## The Site

- Data only the Site's own pages use goes through a server function
  (`createServerFn` in `src/functions/`). Anything another program calls
  (the CLI, GitHub's webhooks, MCP clients, image and file downloads) is a
  server route under `src/routes/api/` or `src/routes/mcp.ts`.
- Server logic lives in `src/server/`, one module per concern, each
  importing `@tanstack/react-start/server-only`. Functions there take their
  dependencies (`Deps`, `Viewer`) so tests can run them against PGlite.
- Pages load their data in the route's `loader` through TanStack Query
  (`ensureQueryData`), so the server draws them with their data. Loading
  states are skeletons: Astryx's `Skeleton`, laid out with Tailwind.
- Where a page is lives in the address's query (`?screen=people&id=3`), so
  the server can draw it.
- Environment variables are declared once, with T3Env, and read at run
  time: every one in `src/server/env.ts`. Browser ones are named `PUBLIC_`;
  the server writes them into the page and `src/lib/env.ts` reads them
  there. Never build a setting into an image: one image runs anywhere.
- Signing in is Better Auth with GitHub only (`src/server/auth.ts`).

## Styling

Astryx (`@astryxdesign/core`) is the component library; keep its setup
and the existing CSS files. Write new components with Tailwind classes. Add
a shadcn component only when Astryx has nothing for the job.

## Comments

Write no comments, except a short JSDoc on the main exported functions
saying what the function does. No comments in migrations, configuration or
tests. The one exception is the version after a pinned action in a
workflow (`uses: owner/action@<sha> # v1.2.3`), which Renovate updates.

## Releases

Pull request titles and commits are conventional (`feat:`, `fix:`,
`chore:` and so on): release-please builds the version and the changelog
from them. Never edit the version or `CHANGELOG.md` by hand.
Every setting of the Site and the Builder is read at run time, so the
Docker images CI publishes run on any server.

## Working here

Work on a branch, never on `main`, and open a pull request. Never publish
or deploy unless asked to at that moment. Renovate keeps dependencies
current and waits seven days after each release before it proposes it.
