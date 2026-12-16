# ADR 0001: Own native Capacitor plugins instead of third-party audio plugins

Status: accepted

## Context

Background audio, lock-screen controls and secure storage need native APIs. Community plugins for these are unmaintained or have unclear licenses.

## Decision

Define the engine contract in TypeScript (`packages/audio`: `AudioEngine`, revision-based state mirror) and implement it natively per platform (Media3 on Android, AVPlayer on iOS, Rust on desktop). The native side is the authority; JS mirrors it via a revision counter.

## Consequences

Contract and state machine are tested in TypeScript. The native engines (S23–S28) are **BLOCKED**: no JDK 21/Android SDK, Xcode or Rust here. Until they exist the app plays through a simulated engine in the web harness only.
