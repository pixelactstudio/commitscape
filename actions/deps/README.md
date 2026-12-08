# commitscape dependency watch, every week

This action keeps one open issue that lists the direct dependencies of your
repository that need a look:

- **Retired:** deprecated on its registry, or archived on GitHub.
- **Abandoned:** no commit and no release in the last 365 days.
- **One person:** one person made more than 80% of its commits in the last
  year (Bus Factor 1).

It reads every `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`,
`requirements*.txt` and `requirements/*.txt` on the default branch, with their
lockfiles, leaving out `node_modules/`, `vendor/`, `third_party/`, `fixtures/`,
`testdata/` and `examples/` folders, and asks
npm, crates.io, the Go proxy and PyPI about each dependency, then GitHub
about its repository, with the workflow's own token. It runs the
[`commitscape` npm package](https://www.npmjs.com/package/commitscape) on
the runner.

The issue is found by a `<!-- commitscape-deps -->` marker in its text, so
each run edits the same issue. When nothing is flagged, the issue says so
and stays open. When nothing is flagged and there is no issue yet, none is
made.

```yaml
# .github/workflows/commitscape-deps.yml
name: commitscape dependency watch
on:
  schedule:
    - cron: "17 6 * * 1"
  workflow_dispatch:
permissions:
  contents: read
  issues: write
jobs:
  deps:
    runs-on: ubuntu-latest
    steps:
      - uses: pixelactstudio/commitscape/actions/deps@v1
```

The action checks out the default branch itself, so it needs no checkout
step before it. The same list is in the job summary of every run.

## Inputs

| Input | Default | What it is |
|---|---|---|
| `version` | `latest` | The version of the `commitscape` npm package to run |
| `title` | `Dependency watch` | The issue's title |
| `label` | `dependencies` | The issue's label, created when the repository lacks it |
| `token` | `${{ github.token }}` | Reads the dependencies' repositories and writes the issue; it needs `issues: write` |
| `binary` | | A `commitscape` binary to run instead of the npm package, kept outside the workspace (in `runner.temp`, say), which the action's checkout cleans |

## Outputs

| Output | What it is |
|---|---|
| `flagged` | `true` when any dependency is flagged |
| `issue` | The number of the issue written, empty when none was |

## Try it first

The same list comes from the command line:

```sh
npx commitscape deps --flagged
npx commitscape deps --format markdown --flagged
npx commitscape deps --offline --format json
```

`--offline` asks no registry and no GitHub: it lists what the manifests
declare, each with the status unknown.
