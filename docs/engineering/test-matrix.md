# Test matrix and evidence

Numbers below were produced by `bun run test`, `bun run test:coverage` and `bun run test:e2e` on the commit
that precedes the documentation commits (`aeb7a0f`). Nothing here comes from a device or a real Navidrome server.

## Automated suites

| Suite                                                                         | Command            | Files  | Tests   | Result                              |
| ----------------------------------------------------------------------------- | ------------------ | ------ | ------- | ----------------------------------- |
| `apps/player` (composition, bootstrap, routes)                                | `bun run test`     | 11     | 72      | pass                                |
| `packages/audio` (state machine, controller, scrobble, sources)               | same               | 4      | 58      | pass                                |
| `packages/core`                                                               | same               | 3      | 20      | pass                                |
| `packages/i18n` (pt-BR/en parity)                                             | same               | 1      | 12      | pass                                |
| `packages/offline` (manifest, scheduler, promote, cache, sync)                | same               | 12     | 118     | pass                                |
| `packages/opensubsonic` (API, fixtures, MSW, fast-check)                      | same               | 16     | 192     | pass                                |
| `packages/platform`                                                           | same               | 4      | 28      | pass                                |
| `packages/storage`                                                            | same               | 2      | 22      | pass                                |
| `packages/ui` (RTL, jsdom)                                                    | same               | 26     | 180     | pass                                |
| `scripts` (audit, preflight, build plan, manifest)                            | same               | 5      | 31      | pass                                |
| `tests/fixtures`                                                              | same               | 1      | 10      | pass                                |
| `tests/integration` (Capacitor/Tauri config, workflows, scale and resilience) | same               | 4      | 21      | pass                                |
| **Total (unit + integration)**                                                | `bun run test`     | **89** | **764** | **764 passed, 0 failed, 0 skipped** |
| End-to-end (Playwright, system Chrome, synthetic server)                      | `bun run test:e2e` | 1      | 12      | 12 passed                           |

## Coverage (`bun run test:coverage`, v8)

| Metric     | Value                 |
| ---------- | --------------------- |
| Statements | 89.69 % (3560 / 3969) |
| Branches   | 81.81 % (2006 / 2452) |
| Functions  | 88.66 % (1095 / 1235) |
| Lines      | 93.51 % (3199 / 3421) |

Coverage includes `packages/*/src` and `apps/player/src`. It does not include `scripts/`, native code (none is built) or E2E.

## Acceptance gates (plan §6)

| Gate           | Evidence                                                                                                                | Status                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Domain         | invariants and fast-check properties for queue, scopes, retries, references                                             | TESTED                                      |
| API            | valid and malformed fixtures, HTTP and envelope errors, MSW; no real server                                             | TESTED (fixtures only)                      |
| Offline        | 50 000-track search, 5 000-artifact manifest and eviction, 1 000 queued downloads with concurrency ≤ 2, simulated crash | TESTED (in memory)                          |
| UX             | RTL per screen, Playwright flows, 320–1920 px overflow check, pt/en parity, keyboard shortcuts                          | TESTED (desktop Chrome only)                |
| Security       | `audit:security`, `audit:licenses`, CSP test, redaction tests                                                           | TESTED                                      |
| Mobile         | build, native test, physical install, 8 h background, 100 transitions, BT/call/lock                                     | **NOT RUN / BLOCKED**                       |
| Desktop        | build and run on real Windows and Linux, system controls, offline playback                                              | **NOT RUN / BLOCKED**                       |
| Real Navidrome | compatibility against a real server version                                                                             | **NOT RUN** (forbidden to contact one here) |

## Not covered

Contrast ratios were not measured with a tool; screen-reader behavior was checked only through RTL role queries.
The E2E mock proves UI behavior, not server compatibility.
