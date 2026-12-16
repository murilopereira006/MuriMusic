# ADR 0009: Lyrics offset semantics

Status: accepted

## Context

Synced lyrics may carry an offset; applying it twice shifts every line.

## Decision

OpenSubsonic `offset` is in milliseconds and a positive value makes lyrics appear sooner, so each line's start is `start - offset`, clamped at zero. It is applied exactly once, in `packages/opensubsonic/src/lyrics.ts`; the UI compares line times to playback position only.

## Consequences

Covered by unit tests in the lyrics parser.
