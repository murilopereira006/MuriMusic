# ADR 0016: CSP allows any https host

Status: accepted

## Context

The Navidrome host is user-configured, so `connect-src` cannot list it.

## Decision

`apps/player/csp.ts` is the single source: no `eval`, no inline scripts, no remote scripts, no plugins; `img/media/connect` allow `https:` (and `http:` for opt-in LAN). Injected as a meta tag in production builds and copied to `tauri.conf.json` (test keeps them equal).

## Consequences

XSS impact is limited to the bundle's own origin; network sources are wider than ideal by necessity.
