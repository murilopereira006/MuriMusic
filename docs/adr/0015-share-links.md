# ADR 0015: Share links are public with a visible expiry

Status: accepted

## Context

`createShare` produces a URL anyone can open.

## Decision

Default expiry 7 days, shown before and after creation; the UI explains the link is public. System sharing uses `navigator.share` with clipboard fallback.

## Consequences

`downloadable` is always false.
