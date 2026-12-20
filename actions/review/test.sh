#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
binary="${1:?give the commitscape binary to test}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

repo="$work/repo"
mkdir -p "$repo/src/core" "$repo/tests"
clock=$(( $(date +%s) - 60 * 86400 ))
commit() {
  clock=$((clock + 86400))
  git -C "$repo" add -A
  GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL="$2@users.noreply.github.com" GIT_AUTHOR_DATE="@$clock +0000" \
    GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL="$2@users.noreply.github.com" GIT_COMMITTER_DATE="@$clock +0000" \
    git -C "$repo" commit -q -m "$3"
}
git -C "$repo" init -q -b main
for k in 1 2 3 4 5 6; do
  for i in 1 2 3 4; do echo "ann $k.$i" >> "$repo/src/core/engine.rs"; done
  echo "test $k" >> "$repo/tests/engine_test.rs"
  commit Ann ann "engine and its test"
done
for k in 1 2 3 4 5; do
  echo "bob $k" >> "$repo/src/core/other.rs"
  commit Bob bob other
done
echo "cat 1" >> "$repo/src/core/engine.rs"
commit Cat cat "cat's line"
git -C "$repo" checkout -q -b feature
sed -i 's/^ann 2\./ann 2 changed./; s/^ann 3\./ann 3 changed./' "$repo/src/core/engine.rs"
commit Cat cat "the pull request"
git -C "$repo" checkout -q main

COMMITSCAPE_TELEMETRY=0 "$binary" review "$repo" --base main --head feature --author cat --offline --no-cache \
  --format json > "$work/review.json"
review="$work/review.json"
[ "$(jq '.reviewers | length' "$review")" -gt 0 ] || fail "someone is suggested to review"
[ "$(jq -r '.reviewers[0].person.login' "$review")" = ann ] || fail "Ann, who wrote the lines, is suggested first"
jq -e '[.reviewers[].person.login] | index("cat") == null' "$review" > /dev/null || fail "the author is never suggested"
[ "$(jq -r '.hotspots[0].path' "$review")" = src/core/engine.rs ] || fail "the Hotspot it changes is named"
[ "$(jq -r '.holders[0].path' "$review")" = src/core/engine.rs ] || fail "the Hotspot's holders are named"
jq -e '.holders[0].people | map(.login) | index("ann") != null and index("cat") == null' "$review" > /dev/null \
  || fail "Ann holds the Hotspot and the author is left out"

mkdir -p "$work/bin"
cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
set -euo pipefail
echo "gh $*" >> "$FAKE_GH_LOG"
case "$1 $2" in
  "pr edit") exit 0 ;;
  api*)
    login="${2##*/}"
    [[ ",$FAKE_COLLABORATORS," == *",$login,"* ]]
    ;;
  *) echo "unexpected gh call: $*" >&2; exit 1 ;;
esac
GH
chmod +x "$work/bin/gh"
request() {
  : > "$work/gh.log"
  : > "$work/output"
  PATH="$work/bin:$PATH" FAKE_GH_LOG="$work/gh.log" FAKE_COLLABORATORS="$1" GITHUB_REPOSITORY=acme/rocket \
    GITHUB_OUTPUT="$work/output" REVIEW="$review" AUTHOR=cat NUMBER=5 bash "$here/request.sh" > /dev/null
}
request ann,cat
grep -q '^gh pr edit 5 --repo acme/rocket --add-reviewer ann$' "$work/gh.log" || fail "Ann, a collaborator, is asked to review"
grep -q '^requested=ann$' "$work/output" || fail "who was asked is an output"
request cat
if grep -q 'pr edit' "$work/gh.log"; then fail "nobody but collaborators is asked"; fi
grep -q '^requested=$' "$work/output" || fail "nobody asked leaves the output empty"

gate() { REVIEW="$1" REVIEWERS="$2" GITHUB_STEP_SUMMARY="$work/summary" bash "$here/gate.sh" > /dev/null 2>&1; }
gate "$review" "ann" || fail "the gate passes when a holder reviews"
gate "$review" "Bob, ANN" || fail "logins are matched whatever their case"
if gate "$review" "bob"; then fail "the gate fails when no holder reviews"; fi
grep -q 'src/core/engine.rs' "$work/summary" || fail "the gate names the Hotspot"
jq '.holders[0].people = []' "$review" > "$work/alone.json"
if gate "$work/alone.json" "ann,bob"; then fail "the gate fails when nobody but the author holds a Hotspot"; fi
jq '.holders = []' "$review" > "$work/none.json"
gate "$work/none.json" "" || fail "the gate passes when no Hotspot changes"

echo "PASS actions/review"
