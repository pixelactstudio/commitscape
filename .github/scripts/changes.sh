#!/usr/bin/env bash
set -euo pipefail

words='^(docs/|(AGENTS|CLAUDE|CONTEXT|CHANGELOG|DEPLOY)\.md$)'
typescript='^(apps/(site|builder|landing|docs)/|packages/(server|ui)/|tooling/|(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|turbo\.json|vite\.config\.ts)$)'
fixtures='^packages/ui/src/compare/fixtures/'
rust='crates/|xtask/|Cargo\.|\.cargo/|rust-toolchain|clippy\.toml'
node='tooling/|package\.json|pnpm-|turbo\.json|vite\.config'
image='\.dockerignore|\.github/(workflows/docker\.yml|scripts/changes\.sh)'

jobs_for() {
  local code rustic
  code="$(grep -vE "$words" || true)"
  rustic="$(grep -E "$fixtures" <<< "$code" || grep -vE "$typescript" <<< "$code" || true)"
  echo "code=$([ -n "$code" ] && echo true || echo false)"
  echo "rust=$([ -n "$rustic" ] && echo true || echo false)"
}

image_for() {
  local reads
  case "$1" in
    site) reads="$node|packages/|apps/site/" ;;
    builder) reads="$node|$rust|packages/(data|server)/|apps/builder/|apps/engine/(Cargo\.toml|src/)" ;;
    engine) reads="$rust|apps/engine/" ;;
    *) echo "changes.sh: no image called $1" >&2 && return 2 ;;
  esac
  if grep -qE "^($reads|$image)"; then echo "build=true"; else echo "build=false"; fi
}

expect() {
  local got
  got="$("${@:3}" <<< "$1" | tr '\n' ' ')"
  [ "$got" = "$2 " ] || { echo "changes.sh: ${*:3} for '$1' gave '$got', not '$2 '" >&2 && exit 1; }
}

check() {
  expect "" "code=false rust=false" jobs_for
  expect "docs/adr/0001.md" "code=false rust=false" jobs_for
  expect "CLAUDE.md" "code=false rust=false" jobs_for
  expect "README.md" "code=true rust=true" jobs_for
  expect "apps/site/src/a.ts" "code=true rust=false" jobs_for
  expect "packages/ui/src/a.tsx" "code=true rust=false" jobs_for
  expect "packages/ui/src/compare/fixtures/compare.json" "code=true rust=true" jobs_for
  expect "package.json" "code=true rust=false" jobs_for
  expect "packages/data/src/types.ts" "code=true rust=true" jobs_for
  expect "apps/engine/src/main.rs" "code=true rust=true" jobs_for
  expect "crates/commitscape-core/src/lib.rs" "code=true rust=true" jobs_for
  expect ".github/workflows/ci.yml" "code=true rust=true" jobs_for
  expect "a/new/folder" "code=true rust=true" jobs_for
  expect $'docs/a.md\napps/docs/a.mdx' "code=true rust=false" jobs_for
  expect "packages/ui/src/a.tsx" "build=true" image_for site
  expect "packages/ui/src/a.tsx" "build=false" image_for builder
  expect "packages/server/src/a.ts" "build=true" image_for builder
  expect "packages/server/src/a.ts" "build=false" image_for engine
  expect "crates/commitscape-core/src/lib.rs" "build=false" image_for site
  expect "crates/commitscape-core/src/lib.rs" "build=true" image_for builder
  expect "Cargo.lock" "build=true" image_for engine
  expect "pnpm-lock.yaml" "build=true" image_for site
  expect ".dockerignore" "build=true" image_for engine
  expect "docs/a.md" "build=false" image_for site
}

check
[ "${GITHUB_EVENT_NAME:-}" = pull_request ] && changed=diff || changed=all
if [ "$changed" = diff ]; then
  files="$(git diff --no-renames --name-only HEAD^1 HEAD)"
fi
if [ "${1:-}" = image ]; then
  if [ "$changed" = all ]; then echo "build=true"; else image_for "$2" <<< "$files"; fi
else
  if [ "$changed" = all ]; then printf 'code=true\nrust=true\n'; else jobs_for <<< "$files"; fi
fi
