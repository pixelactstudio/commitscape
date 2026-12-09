# commitscape release notes, on every published release

When you publish a GitHub release, this action adds to its text:

- **Release notes.** The commits that reached the default branch since the
  previous version tag, grouped by kind (features, fixes, performance,
  refactors, documentation, other changes), each with its short sha.
- **A thank-you list.** Everyone who made a commit in the release, with
  their GitHub login where it is known, and a welcome to those contributing
  for the first time. Bots are never thanked.

The notes go below a `<!-- commitscape-release -->` marker. Running the
action again replaces what is below the marker, so the notes are never
added twice. It runs the
[`commitscape` npm package](https://www.npmjs.com/package/commitscape) on
the runner, so your code never leaves it. The only network calls go to npm
and to GitHub, with the workflow's own token.

```yaml
# .github/workflows/commitscape-release.yml
name: commitscape release notes
on:
  release:
    types: [published]
permissions:
  contents: write
jobs:
  notes:
    runs-on: ubuntu-latest
    steps:
      - uses: pixelactstudio/commitscape/actions/release@v1
```

The action checks out the default branch with its whole history, so it
needs no checkout step before it. The previous version tag is the newest
earlier version tag on the default branch (`v1.2.0` follows `v1.1.0`).
When the release's tag is not a version tag on the default branch, the
action leaves the release as it was and says why in a warning.

## Inputs

| Input | Default | What it is |
|---|---|---|
| `version` | `latest` | The version of the `commitscape` npm package to run |
| `mode` | `append` | `append` keeps the release's own text and adds the notes below it; `replace` makes the notes the whole release text |
| `thanks-only` | `false` | Add only the thank-you list, without the notes |
| `token` | `${{ github.token }}` | Edits the release; it needs `contents: write` |
| `binary` | | A `commitscape` binary to run instead of the npm package, kept outside the workspace (in `runner.temp`, say), which the action's checkout cleans |

## Try it before a release

The same notes come from the command line, for a tag or for what is not
tagged yet:

```sh
npx commitscape release-notes --tag v1.2.0
npx commitscape release-notes --tag HEAD --thanks-only
```
