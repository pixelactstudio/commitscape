#!/usr/bin/env bash
set -euo pipefail

output="${GITHUB_OUTPUT:-/dev/null}"
author="$(printf '%s' "${AUTHOR:-}" | tr '[:upper:]' '[:lower:]')"
requested=()
while IFS= read -r login; do
  [ -n "$login" ] || continue
  if [ "$(printf '%s' "$login" | tr '[:upper:]' '[:lower:]')" = "$author" ]; then
    continue
  fi
  if gh api "repos/$GITHUB_REPOSITORY/collaborators/$login" > /dev/null 2>&1; then
    requested+=("$login")
  else
    echo "$login is not a collaborator, so is not asked to review."
  fi
done < <(jq -r '.reviewers[].person.login // empty' "$REVIEW")

list=""
if [ "${#requested[@]}" -gt 0 ]; then
  list="$(IFS=,; echo "${requested[*]}")"
  if gh pr edit "$NUMBER" --repo "$GITHUB_REPOSITORY" --add-reviewer "$list" > /dev/null; then
    echo "Asked $list to review."
  else
    echo "::warning::The token cannot ask for reviewers on this pull request."
    list=""
  fi
else
  echo "No suggested reviewer is a collaborator with a known login, so nobody was asked."
fi
echo "requested=$list" >> "$output"
