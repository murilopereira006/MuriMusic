# ADR 0007: Downloads use `download` (original) or `stream` with explicit bitrate

Status: accepted

## Context

Navidrome serves originals through `download` and transcodes through `stream`.

## Decision

Use `download` when the user's role permits it; otherwise transcoded `stream` with a chosen bitrate. Validate content-type and magic bytes before promoting a file; reject XML error bodies served with HTTP 200.

## Consequences

A failed validation never leaves a playable-looking file behind (atomic promote).
