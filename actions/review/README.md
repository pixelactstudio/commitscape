# commitscape review, notes on every pull request

Reads your repository's history and comments on each pull request with:

- **Suggested reviewers.** Up to three people, each with why: they wrote
  the lines the pull request changes, or they make many of the commits in
  the folders it changes. Only Active people (a commit in the last 180
  days) are suggested, never the pull request's author and never a bot.
- **Hotspots touched.** Changed files that are large and changed often in
  the last year, with their Churn and lines.
- **Usually changes with.** Files that changed together with a changed file
  in at least 70% of its commits (five or more), that the pull request
  leaves alone.

It keeps one comment and updates it on every push. It runs the
[`commitscape` npm package](https://www.npmjs.com/package/commitscape) on
the runner, so your code never leaves it. The only network calls go to npm
and to GitHub, with the workflow's own token.

```yaml
# .github/workflows/commitscape-review.yml
name: commitscape review
on:
  pull_request:
    types: [opened, synchronize, ready_for_review]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: pixelactstudio/commitscape/actions/review@v1
```

The action checks the repository out with its whole history, so it needs
no checkout step before it. It keeps commitscape's cache in the Actions
cache, keyed by the pull request's base commit, so later runs only read
what is new.

## Inputs

| Input | Default | What it is |
|---|---|---|
| `version` | `latest` | The version of the `commitscape` npm package to run |
| `window` | `1y` | The Window whose commits choose reviewers, Hotspots and the files that change together: `30d`, `90d`, `1y` or `all` |
| `reviewers` | `3` | How many reviewers to suggest at most |
| `comment` | `true` | Comment on the pull request. With `false` the notes go to the job summary |
| `request` | `false` | Ask the suggested reviewers who are collaborators to review, never the author; needs `pull-requests: write` |
| `gate` | `false` | Fail the check when the pull request changes a Hotspot and none of the Active people who hold it (its owners in the Window, the author aside) is asked to review or has reviewed |
| `token` | `${{ github.token }}` | Reads authors' GitHub logins and writes the comment |
| `binary` | | A `commitscape` binary to run instead of the npm package, kept outside the workspace (in `runner.temp`, say), which the action's checkout cleans |

## Outputs

| Output | What it is |
|---|---|
| `reviewers` | The suggested reviewers' GitHub logins, comma-separated |
| `hotspots` | How many Hotspots the pull request touches |
| `requested` | The GitHub logins asked to review, comma-separated |

Request the suggested reviewers in a later step:

```yaml
      - id: review
        uses: pixelactstudio/commitscape/actions/review@v1
      - if: steps.review.outputs.reviewers != ''
        env:
          GH_TOKEN: ${{ github.token }}
          REVIEWERS: ${{ steps.review.outputs.reviewers }}
          NUMBER: ${{ github.event.pull_request.number }}
        run: gh pr edit "$NUMBER" --repo "$GITHUB_REPOSITORY" --add-reviewer "$REVIEWERS"
```

## Pull requests from forks

GitHub gives a pull request from a fork a token that cannot comment. The
action then writes the same notes to the job summary instead, as it does
whenever the token cannot comment. It never uses `pull_request_target`, so
it never runs a fork's code with a token that can write.

## How reviewers are chosen

Each person scores two halves, weighed equally:

- the lines blame gives them among the lines the pull request modifies or
  deletes, plus three lines either side of where it only adds;
- the commits they made in the Window to the folders the pull request
  changes.

Each half is divided by its total. People are named by their GitHub login,
from their noreply address or else from GitHub with the workflow's token.
Someone GitHub knows no login for is named without an `@`.

## On your machine

The same notes, from a terminal:

```sh
npx commitscape review --base main --head my-branch
npx commitscape review --base main --head my-branch --format json
```
