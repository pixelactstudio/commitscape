#!/usr/bin/env bash
set -euo pipefail

marker="<!-- commitscape-deps -->"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
output="${GITHUB_OUTPUT:-/dev/null}"

{
  echo "$marker"
  echo
  cat "$DEPS"
  echo
  echo "Written by the commitscape dependency watch, which edits this issue on every run."
} > "$work/body.md"

gh api --paginate "repos/$GITHUB_REPOSITORY/issues?state=open&per_page=100" \
  --jq ".[] | select(.pull_request == null) | select((.body // \"\") | contains(\"$marker\")) | .number" > "$work/found.txt"
number="$(head -n 1 "$work/found.txt")"

if [ -n "$number" ]; then
  gh issue edit "$number" --repo "$GITHUB_REPOSITORY" --title "$TITLE" --body-file "$work/body.md" > /dev/null
  echo "issue=$number" >> "$output"
  echo "Updated issue #$number."
  exit 0
fi

if [ "$FLAGGED" != "true" ]; then
  echo "issue=" >> "$output"
  echo "No dependency is flagged and there is no open issue, so none was created."
  exit 0
fi

encoded="$(printf '%s' "$LABEL" | jq -sRr @uri)"
if ! gh api "repos/$GITHUB_REPOSITORY/labels/$encoded" > /dev/null 2>&1; then
  gh label create "$LABEL" --repo "$GITHUB_REPOSITORY" --color 0366d6 --description "Dependencies that need a look" > /dev/null
fi

url="$(gh issue create --repo "$GITHUB_REPOSITORY" --title "$TITLE" --label "$LABEL" --body-file "$work/body.md")"
number="${url##*/}"
echo "issue=$number" >> "$output"
echo "Created issue #$number."
