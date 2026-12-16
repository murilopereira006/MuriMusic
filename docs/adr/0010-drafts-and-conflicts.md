# ADR 0010: Offline playlist drafts and explicit conflict resolution

Status: accepted

## Context

Playlists edited offline may diverge from the server.

## Decision

Edits are stored as drafts and replayed on reconnect with the server `changed` marker. If it moved, the user chooses keep mine / keep server; nothing is overwritten silently.

## Consequences

Playlist detail offline only works from data loaded in the current session (no persisted playlist cache yet).
