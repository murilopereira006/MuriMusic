# ADR 0014: Optimistic favorites with overrides

Status: accepted

## Context

Starring must feel instant but the server is the source of truth.

## Decision

Apply a query-cache override immediately; the sync journal keeps only the final intent per item and reverts the override if the write is rejected.

## Consequences

Rapid toggles collapse to one request.
