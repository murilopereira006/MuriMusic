# ADR 0002: Capacitor 8.7.1 and TypeScript 6.0.3 pins

Status: accepted

## Context

Capacitor 9 and TypeScript 7 were available. Capacitor 8.x was kept as the baseline that the scaffolded platforms and the plugin set were validated against, and TypeScript 7 changes the compiler pipeline.

## Decision

Pin Capacitor 8.7.1 and TypeScript 6.0.3 with exact versions and a committed lockfile.

## Consequences

Upgrade as one reviewed change once the plugin set supports it; `bun run check` and the audits are the safety net.
