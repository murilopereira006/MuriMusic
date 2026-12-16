# Run guide

```bash
bun install --frozen-lockfile
bun run dev                 # Vite dev server (web harness: simulated audio, in-memory secure store)
bun run check               # lint + format + typecheck + tests + build
bun run test:coverage
bun run test:e2e            # needs Google Chrome; starts a loopback mock server and a preview, stops them after
bun run audit:licenses
bun run audit:security      # `bun audit` needs network access to the registry
bun run preflight [platform]
bun run build:android -- --variant debug|release
bun run build:ios
bun run build:desktop
bun run artifacts:manifest
```

Platform builds exit with code 3 and print `NOT RUN` when the toolchain is missing. They never create placeholder artifacts.

## Using the web harness against a server

Open the dev URL, enter a Navidrome address and credentials. Because the harness keeps credentials in memory only,
reloading the page signs you out. This is expected; real persistence needs the native secure-store plugins.
