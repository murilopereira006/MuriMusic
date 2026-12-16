# ADR 0017: E2E against a synthetic loopback server

Status: accepted

## Context

No real Navidrome may be contacted.

## Decision

Playwright drives the production bundle against `tests/e2e/mock-navidrome.ts` (invented fixtures, loopback only, stopped after the run) using the system Chrome (`channel: 'chrome'`, no browser download).

## Consequences

The mock proves UI flows, not server compatibility; real-server integration remains a manual gate.
