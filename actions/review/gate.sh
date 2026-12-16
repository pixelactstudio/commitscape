#!/usr/bin/env bash
set -euo pipefail

summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
reviewers=",$(printf '%s' "${REVIEWERS:-}" | tr '[:upper:]' '[:lower:]' | tr -d ' '),"
failed=()
while IFS=$'\x1f' read -r path logins names; do
  covered=false
  IFS=, read -ra people <<< "$logins"
  for p in "${people[@]}"; do
    if [ -n "$p" ] && [[ "$reviewers" == *",$(printf '%s' "$p" | tr '[:upper:]' '[:lower:]'),"* ]]; then
      covered=true
    fi
  done
  if [ "$covered" != true ]; then
    if [ -n "$names" ]; then
      failed+=("\`$path\`: held by $names, none of them a reviewer")
    else
      failed+=("\`$path\`: nobody Active but the author holds it")
    fi
  fi
done < <(jq -r '.holders[] | [.path, ([.people[].login // empty] | join(",")), ([.people[] | if .login then "@" + .login else .name end] | join(", "))] | join("\u001f")' "$REVIEW")

if [ "${#failed[@]}" -eq 0 ]; then
  echo "Quality gate passed: every Hotspot this changes has an Active holder reviewing."
  exit 0
fi
{
  echo
  echo "**Quality gate failed:** this changes Hotspots that no Active holder reviews."
  echo
  printf -- '- %s\n' "${failed[@]}"
} >> "$summary"
printf '::error::Hotspot changed with no Active holder reviewing: %s\n' "${failed[@]}"
exit 1
