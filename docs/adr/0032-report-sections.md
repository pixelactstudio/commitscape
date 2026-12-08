# New Report data is a Section of one of three kinds, read the same way on the Site and in a Shared Report

Every new piece of a Report is a Section: one answer under one key (`/api/<name>?<params>`) in the Report's data, with its shape a Rust struct in `crates/commitscape-report/src/sections/` from which the web's types are generated. The UI reads every Section through its Data Source, so one component draws it on the Site and in a Shared Report. Sections come in three kinds, by where their inputs live, and each kind has one path to the Site and one into a Shared Report.

## Status

accepted (2026-12-08). Builds on ADR-0028 (the engine service answers from packs) and ADR-0031 (standard screens stored beside each pack). ADR-0016 (Shared Reports) and ADR-0019's rule that no email address leaves the Builder stand.

## Context

The Report is gaining screens that need data the existing screens do not: facts that need people's email addresses, which a Pack blanks; facts from GitHub and package registries, which change while the head does not; and answers over release tags and the Mainline. Each of these could have been wired on its own, through its own route, store and Shared Report field, which would have given the Site and a Shared Report different answers and made every addition touch the engine, the Builder, the Site and the CLI. A Shared Report must carry the same data as the Site as far as possible, without the Site ever reading git or asking GitHub with a token that is not the right person's.

## Decision

- **Window Section.** Worked out from the Index, the releases and their commits, the Mainline and Main Arrival, for a Window or for the whole history (`sections::answer`). The engine service answers it from the Pack when a path is not one of its screens; `report` and `share` write it for every Window, or for every set of params the Section lists (`sections::written`). Nothing is stored for it on the Site. Vitals is the first.
- **Head Section.** Worked out from what a Pack drops, such as email addresses, while the history is read (`sections::head::of`). `commitscape build` writes them to `sections.json`; the Builder merges them into the pack's stored screens, so the engine service answers them with no other change. `report` and `share` put them in the Report directly. Only aggregates leave: Affiliation names domains, never an address.
- **Gathered Section.** Read from GitHub and package registries and from the manifests at HEAD by `commitscape gather`, the same Rust in every place. On the Site the Builder's `gather` job runs it with the repository's installation token or a token a signed-in person lent, never the Site token, and stores `{key: answer}` in R2 with a row in `gathered`; the Site answers these keys from there, not the engine service, answers 202 while one is being read, and reads them again after a day. `share` runs the same gather on the person's machine with their own token, and `--offline` asks nothing.
- **One list of keys per kind** (`WINDOWED`, `UNWINDOWED`, `HEAD_KEYS`, `GATHERED_KEYS`) tells the engine's parity test, the Site and the generated `packages/data/src/sections.ts` which is which.
- **The UI reads Sections with `useSection`,** which tells a Section being read (`gathering`) from one the Report was written without (`missing`), so an older Shared Report or Pack shows a plain note rather than an error.
- **A share upload names its kind.** A missing `kind` (every upload before this) or `"report"` is a Report; `"compare"` and `"org"` are bundles of several repositories; a kind the Site does not know says the link needs a newer Site (`readShared`).

## Considered

- **Asking GitHub when a page is viewed, with the viewer's token.** It would be fresher, but it needs a second implementation in TypeScript, and a Shared Report could not carry the same answer. The gather job is one Rust implementation for the Site, the CLI and the Actions.
- **Keeping email addresses in the Pack** so Affiliation could be a Window Section: every pack would then hold addresses, which ADR-0019 forbids.
- **A new Pack format for each new input.** Window Sections need only what Packs already hold (releases, Mainline, arrival); data that does not fit goes into a Head or Gathered Section instead.

## Consequences

- Adding a Section is a Rust module, an entry in one key list and, for a Shared Report, nothing else; the engine service, the Builder and the Site need no change. A Report screen is one entry in `SCREEN_LIST` (`packages/ui/src/route.ts`) and one in `SCREEN_VIEWS` (`packages/ui/src/screens/registry.tsx`).
- A Shared Report grows by the Window Sections of every Window and the Head and Gathered Sections; it stays far under the upload limit.
- A Gathered Section on the Site may be up to a day old, and a repository built without a lent token shows that GitHub was not asked until a signed-in person opens it.
- A Pack or Shared Report made before a Section existed lacks its key, and the screen says the Report was written without it.
