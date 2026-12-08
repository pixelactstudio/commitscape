#!/usr/bin/env bash
set -euo pipefail

marker="<!-- commitscape-release -->"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if [ "$MODE" = "replace" ]; then
  : > "$work/kept.md"
else
  gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json body --jq .body > "$work/body.md"
  awk -v marker="$marker" '{ line = $0; sub(/\r$/, "", line) } line == marker { exit } { print line }' "$work/body.md" > "$work/before.md"
  awk 'NF { for (; blank > 0; blank--) print ""; print; next } { blank++ }' "$work/before.md" > "$work/kept.md"
fi

{
  if [ -s "$work/kept.md" ]; then
    cat "$work/kept.md"
    echo
  fi
  echo "$marker"
  echo
  cat "$NOTES"
} > "$work/notes.md"

gh release edit "$TAG" --repo "$GITHUB_REPOSITORY" --notes-file "$work/notes.md" > /dev/null
echo "Wrote the release notes into the release $TAG ($MODE)."
