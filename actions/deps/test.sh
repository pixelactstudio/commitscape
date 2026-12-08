#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin"
cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
set -euo pipefail
state="$FAKE_GH_STATE"
echo "gh $*" >> "$state/calls.log"
flag() {
  local name="$1"; shift
  while [ $# -gt 0 ]; do
    if [ "$1" = "$name" ]; then echo "$2"; return; fi
    shift
  done
}
case "$1 $2" in
  "api --paginate")
    jq -c "$(flag --jq "$@")" "$state/issues.json" | sed 's/^"//; s/"$//'
    ;;
  "label create")
    jq --arg n "$3" '. + [$n]' "$state/labels.json" > "$state/labels.tmp" && mv "$state/labels.tmp" "$state/labels.json"
    ;;
  "issue create")
    n=$(( $(jq 'map(.number) | max // 0' "$state/issues.json") + 1 ))
    jq --argjson n "$n" --arg t "$(flag --title "$@")" --arg l "$(flag --label "$@")" --rawfile b "$(flag --body-file "$@")" \
      '. + [{number: $n, title: $t, labels: [$l], body: $b, state: "open"}]' "$state/issues.json" > "$state/issues.tmp" && mv "$state/issues.tmp" "$state/issues.json"
    echo "https://github.com/acme/shop/issues/$n"
    ;;
  "issue edit")
    jq --argjson n "$3" --arg t "$(flag --title "$@")" --rawfile b "$(flag --body-file "$@")" \
      'map(if .number == $n then .title = $t | .body = $b else . end)' "$state/issues.json" > "$state/issues.tmp" && mv "$state/issues.tmp" "$state/issues.json"
    ;;
  api*)
    label="${2##*/}"
    jq -e --arg l "$(printf '%b' "${label//%/\\x}")" 'index($l) != null' "$state/labels.json" > /dev/null
    ;;
  *)
    echo "unexpected gh call: $*" >&2
    exit 1
    ;;
esac
GH
chmod +x "$work/bin/gh"

fresh() {
  rm -rf "$work/state"
  mkdir -p "$work/state"
  echo '[{"number": 7, "title": "A pull request", "body": "<!-- commitscape-deps -->", "pull_request": {}, "state": "open"}]' > "$work/state/issues.json"
  echo '["bug"]' > "$work/state/labels.json"
  : > "$work/state/calls.log"
}

run() {
  printf '%s\n' "$2" > "$work/deps.md"
  PATH="$work/bin:$PATH" FAKE_GH_STATE="$work/state" GITHUB_REPOSITORY=acme/shop GITHUB_OUTPUT="$work/output" \
    TITLE="Dependency watch" LABEL="needs look" FLAGGED="$1" DEPS="$work/deps.md" bash "$here/upsert.sh"
}

issues() { jq '[.[] | select(.pull_request == null)]' "$work/state/issues.json"; }

fail() { echo "FAIL: $*" >&2; exit 1; }

fresh
run true $'**Dependency watch.** 1 of 3 direct dependencies is flagged: 1 retired.\n\n| Dependency | Ecosystem |'
[ "$(issues | jq length)" = 1 ] || fail "the first run creates one issue"
[ "$(issues | jq -r '.[0].title')" = "Dependency watch" ] || fail "the issue has the title"
[ "$(issues | jq -r '.[0].labels[0]')" = "needs look" ] || fail "the issue has the label"
issues | jq -r '.[0].body' | grep -q '^<!-- commitscape-deps -->$' || fail "the body starts with the marker"
issues | jq -r '.[0].body' | grep -q '1 retired' || fail "the body holds the Markdown"
jq -e 'index("needs look") != null' "$work/state/labels.json" > /dev/null || fail "the missing label is created"
grep -q '^issue=8$' "$work/output" || fail "the issue number is an output"

run true $'**Dependency watch.** 2 of 3 direct dependencies are flagged: 2 one person.\n\n| Dependency | Ecosystem |'
[ "$(issues | jq length)" = 1 ] || fail "the second run creates no other issue"
issues | jq -r '.[0].body' | grep -q '2 one person' || fail "the second run updates the issue"
[ "$(grep -c 'label create' "$work/state/calls.log")" = 1 ] || fail "the label is created once"

run false '**Dependency watch.** No dependency is flagged among 3 direct dependencies.'
[ "$(issues | jq length)" = 1 ] || fail "nothing flagged keeps the one issue"
issues | jq -r '.[0].body' | grep -q 'No dependency is flagged' || fail "nothing flagged says so in the issue"
[ "$(issues | jq -r '.[0].state')" = open ] || fail "the issue stays open"

fresh
run false '**Dependency watch.** No dependency is flagged among 3 direct dependencies.'
[ "$(issues | jq length)" = 0 ] || fail "nothing flagged and no issue creates none"
if grep -q 'label create\|issue create' "$work/state/calls.log"; then fail "nothing is written"; fi

echo "PASS actions/deps"
