# ADR 0004: HashRouter for the embedded bundle

Status: accepted

## Context

Capacitor and Tauri serve static assets with no server-side route fallback; a service worker or PWA is out of scope.

## Decision

Use `HashRouter` so deep links and reloads work from `file`/custom schemes without server rewrites.

## Consequences

URLs contain `#/…`. The E2E suite uses the same scheme.
