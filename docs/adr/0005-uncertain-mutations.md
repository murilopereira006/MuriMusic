# ADR 0005: Mutations are never blindly retried

Status: accepted

## Context

A write whose reply is lost may or may not have been applied; retrying can duplicate playlist edits or scrobbles.

## Decision

Only idempotent reads are retried. Writes return `applied | not_applied | uncertain | conflict` and the sync layer reconciles (re-read, then decide).

## Consequences

UI shows an honest state ("could not confirm") instead of guessing. Property tests with a fault-injecting fake server cover it.
