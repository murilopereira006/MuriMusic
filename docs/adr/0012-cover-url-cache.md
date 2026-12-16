# ADR 0012: Authenticated cover URLs are ephemeral

Status: accepted

## Context

Subsonic URLs embed authentication parameters.

## Decision

Build cover and stream URLs on demand, keep them in memory only, never persist or log them; logs redact `u`, `t`, `s`, `apiKey`.

## Consequences

Offline cover files are not served yet (placeholders offline).
