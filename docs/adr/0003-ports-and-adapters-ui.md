# ADR 0003: UI depends only on ports; composition lives in the app

Status: accepted

## Context

Screens must be testable without a server, native engine or file system, and platform code must be swappable.

## Decision

`packages/ui` declares ports (`CatalogPort`, `PlayerPort`, `DownloadsPort`, `PlaylistsPort`, `FavoritesPort`, `SyncPort`, `SharePort`) and fakes in `testing.tsx`. `apps/player/src/composition` adapts the real API classes and the offline package to those ports.

## Consequences

Every screen has React Testing Library tests against fakes. The cost is one adapter layer to keep in sync.
