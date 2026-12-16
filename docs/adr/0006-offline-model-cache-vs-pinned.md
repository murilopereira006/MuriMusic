# ADR 0006: Offline model: cache versus pinned downloads

Status: accepted

## Context

Users expect explicit downloads to stay while streamed audio may be evicted.

## Decision

A scoped media manifest keeps artifacts with references. Pinned (album/playlist/track) references are never evicted; the LRU cache only evicts unreferenced items and never the playing track.

## Consequences

Storage settings show both numbers. At 5 000 artifacts eviction is covered by `tests/integration/scale-resilience.test.ts`.
