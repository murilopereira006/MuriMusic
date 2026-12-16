# ADR 0018: Build-time exception for lightningcss (MPL-2.0)

Status: accepted

## Context

Tailwind depends on lightningcss, which is MPL-2.0.

## Decision

Allow it only as an unmodified build tool that is not shipped; the exception list is explicit and tested in `scripts/lib/licenses.ts`.

## Consequences

Any other copyleft package fails `bun run audit:licenses`.
