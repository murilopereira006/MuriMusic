# Contributing

Muri Music is MIT-licensed. Contributions are welcome under the same license.

## Setup

```bash
bun install --frozen-lockfile
bun run check          # lint, format, typecheck, tests, build
bun run test:e2e       # Playwright against a synthetic local server (needs Google Chrome)
bun run audit:licenses && bun run audit:security
```

## Rules

- **TDD**: write a failing test first, make it pass, then refactor.
- **TypeScript strict**: no `any`, `@ts-ignore` or double casts.
- **Architecture**: UI talks to ports (`packages/ui/src/services.tsx`); adapters live in `apps/player/src/composition`.
- **Commits**: atomic, `feat|fix|refactor|chore(scope): imperative summary`; every commit passes lint, typecheck and tests.
- **Dependencies**: permissive licenses only (MIT/BSD/ISC/Apache-2.0), exact versions, lockfile committed, notice added to `THIRD_PARTY_NOTICES.md`.
  Never copy code from GPL/AGPL clients.
- **No telemetry, no extra backend, no remote database, no PWA.**
- Never commit credentials, `.env`, keystores or build outputs.
