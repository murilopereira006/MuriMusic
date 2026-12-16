#!/usr/bin/env sh
# Containerized task runner. The host needs only Docker and Docker Compose.
#   sh docker/scripts/dev.sh <task>      (or: bun run docker:<task>)
set -eu

cd "$(dirname "$0")/../.."
HOST_UID="$(id -u)"; HOST_GID="$(id -g)"
export HOST_UID HOST_GID
mkdir -p dist-artifacts

fe()  { docker compose --profile frontend run --rm frontend sh -c "$1"; }
lx()  { docker compose --profile linux run --rm linux-builder sh -c "$1"; }
ab() { docker compose --profile android run --rm android-builder sh -c "$1"; }

task="${1:-help}"
case "$task" in
  setup)       docker compose --profile frontend build frontend && fe 'bun install --frozen-lockfile' ;;
  lint)        fe 'bun run lint && bun run format:check' ;;
  typecheck)   fe 'bun run typecheck' ;;
  test)        fe 'bun run test' ;;
  properties)  fe 'bun x vitest run --project node packages/core packages/offline packages/audio' ;; # fast-check suites live beside these packages
  e2e)         fe 'bun run test:e2e' ;;
  integration) code=0
               docker compose --profile integration up --build --abort-on-container-exit --exit-code-from integration integration || code=$?
               docker compose --profile integration down -v
               exit "$code" ;;
  audit)       fe 'bun run audit:licenses && bun run audit:security' ;;
  coverage)    fe 'bun run test:coverage' ;;
  rust-test)   lx 'cd apps/player/src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test' ;;
  rust-audit)  lx 'cd apps/player/src-tauri && cargo metadata --format-version 1 --locked 2>/dev/null | bun ../../../docker/scripts/rust-licenses.ts' ;;
  linux)       docker compose --profile linux build linux-builder
               lx 'bun install --frozen-lockfile && bun run build:desktop && mkdir -p /out/linux && cp -r /cache/target/release/bundle /out/linux/ && cp apps/player/src-tauri/Cargo.lock /out/linux/ 2>/dev/null; true' ;;
  swift-core)  docker compose --profile ios run --rm swift-core ;;
  kotlin-queue) docker compose --profile android run --rm kotlin-jvm ;;
  kotlin-test) ab 'cd apps/player/android && ./gradlew --no-daemon testDebugUnitTest lintDebug' ;;
  android)     ab 'bun install --frozen-lockfile && bun run build && cd apps/player && bun x cap sync android && cd android && ./gradlew --no-daemon assembleDebug' ;;
  artifacts)   fe 'bun run artifacts:manifest' ;;
  check)       "$0" lint && "$0" typecheck && "$0" test && "$0" e2e && "$0" audit && "$0" integration ;;
  clean)       # Only containers, networks and cache/test volumes of THIS project. Source and dist-artifacts stay.
               docker compose --profile frontend --profile linux --profile android --profile integration down --volumes --remove-orphans ;;
  help|*)      sed -n '2,3p' "$0"; echo "tasks: setup lint typecheck test properties e2e integration audit coverage rust-test rust-audit linux swift-core kotlin-queue kotlin-test android artifacts check clean" ;;
esac
