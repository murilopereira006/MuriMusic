# ADR 0011: Plain HTTP only with per-login consent

Status: accepted

## Context

Many Navidrome servers live on a LAN without TLS.

## Decision

`https://` by default. `http://` requires an explicit checkbox for that login; the choice is stored with the account, not globally. Credentials are never placed in URLs.

## Consequences

On mobile, cleartext also needs platform network configuration (Android cleartext policy, iOS ATS) that is not included; HTTP is effectively unsupported on phones for now.
