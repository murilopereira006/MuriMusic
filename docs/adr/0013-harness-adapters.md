# ADR 0013: Web harness adapters

Status: accepted

## Context

Native storage, secure store, file transfer and audio are unavailable in a browser and in tests.

## Decision

The browser build uses `LocalStorageFileSystem`, an in-memory secure store, `MemoryMediaFiles` and a simulated `MachineAudioEngine`. They exist so the UI and E2E flows are exercisable; they are not a supported runtime.

## Consequences

Credentials do not survive a reload in the harness. Real persistence needs the native adapters.
