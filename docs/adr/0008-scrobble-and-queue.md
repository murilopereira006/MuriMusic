# ADR 0008: Classic scrobble and `indexBasedQueue` preference

Status: accepted

## Context

OpenSubsonic offers extensions that not every server version supports.

## Decision

Scrobble with the classic `scrobble` endpoint (now-playing, then submission after the listening threshold). Prefer `indexBasedQueue` when negotiated; otherwise keep the queue locally.

## Consequences

Offline scrobbles are recorded by `SyncService.recordScrobble`, **but nothing calls it from playback yet** (pending with the native engine).
