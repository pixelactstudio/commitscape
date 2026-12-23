# commitscape dependency watch, every week

This action keeps one open issue that lists the direct dependencies of your
repository to act on or plan for, each with how far behind it is and why:

- **Act:** a known vulnerability in the version in use (from
  [OSV](https://osv.dev)), or deprecated on its registry or archived on
  GitHub while used at run time.
- **Plan:** deprecated or archived in development, abandoned (no commit and
  no release in the last 365 days) at run time, or two or more majors behind
  at run time.

Dependencies to watch (kept by one person, quiet, abandoned in development,
or a major behind) and fine ones are counted in the issue's first line, not
listed.

It reads every `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`,
`requirements*.txt` and `requirements/*.txt`, `Gemfile`, `composer.json`,
`.csproj`, `.fsproj`, `.vbproj`, `Directory.Packages.props`, `pom.xml` and
GitHub Actions workflow on the default branch, with their lockfiles, leaving
out `node_modules/`, `vendor/`, `third_party/`, `fixtures/`, `testdata/` and
`examples/` folders. It asks npm, crates.io, the Go proxy, PyPI, RubyGems,
Packagist, NuGet and Maven Central about each dependency, OSV about the
versions in use (only the ecosystem, name and version are sent), then GitHub
about its repository, with the workflow's own token. Actions are read from
GitHub alone: their latest release, and whether each is pinned to a commit.
It runs the [`commitscape` npm package](https://www.npmjs.com/package/commitscape)
on the runner.

The issue is found by a `<!-- commitscape-deps -->` marker in its text, so
each run edits the same issue. When nothing is flagged, the issue says so
and stays open. When nothing is flagged and there is no issue yet, none is
made. When a registry, OSV or GitHub gives no answer, the first line says for
how many dependencies, and none of them counts as fine or abandoned.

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

The action checks out the default branch itself, with its whole history so
the manifests' history counts, and needs no checkout step before it. The
same list is in the job summary of every run.

## Inputs

| Input | Default | What it is |
|---|---|---|
| `version` | `latest` | The version of the `commitscape` npm package to run |
| `title` | `Dependency watch` | The issue's title |
| `label` | `dependencies` | The issue's label, created when the repository lacks it |
| `fail-on` | | Fails the job, after the issue is written, when any dependency is at this priority or above: `act` or `plan` |
| `token` | `${{ github.token }}` | Reads the dependencies' repositories and writes the issue; it needs `issues: write` |
| `binary` | | A `commitscape` binary to run instead of the npm package, kept outside the workspace (in `runner.temp`, say), which the action's checkout cleans |
| `issue` | `true` | Whether to write the issue; with `false` the watch goes to the job summary only |

## Outputs

| Output | What it is |
|---|---|
| `flagged` | `true` when any dependency is to act on or plan for |
| `count` | How many dependencies are to act on or plan for |
| `complete` | `false` when a registry, OSV or GitHub did not answer about every dependency, so one to act on may be missing from the count |
| `issue` | The number of the issue written, empty when none was |

## Try it first

The same list comes from the command line:

```sh
npx commitscape deps --flagged
npx commitscape deps --format markdown --flagged
npx commitscape deps --fail-on act
npx commitscape deps --offline --format json
```

`--fail-on act` (or `plan`) exits with an error when any dependency is at
that priority or above. `--offline` asks no registry, no OSV and no GitHub:
it lists what the manifests declare, each with the priority unknown. With a
full clone, the JSON also holds the manifests' history: when each dependency
was added and by whom, and how many of its bumps a Bot made.
