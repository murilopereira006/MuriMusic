# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Use GitHub's private vulnerability
reporting ("Security" tab → "Report a vulnerability") on the project repository. Include the version or
commit, the platform, the steps to reproduce and the impact. Expect an acknowledgement within a few days.

## What Muri Music protects

- **Credentials** (password or API key) are kept only in the platform secure store (Keychain, Keystore,
  Credential Manager, Secret Service) and never in plain persistent storage, URLs, logs or error messages.
  The web test harness uses an in-memory store and is not a supported way to run the app.
- **Authenticated media URLs** are built on demand, kept in memory and never persisted or logged.
- **Transport**: `https://` by default. Plain `http://` needs an explicit, per-login consent for LAN servers.
- **No telemetry, analytics or crash reporting.** The only network peer is the Navidrome server you configure.
  `bun run audit:security` fails if a known analytics package or a beacon/WebSocket primitive appears.
- **Logs** are redacted (token, salt, password, API key, `u`/`t`/`s`/`apiKey` query parameters).
- **Content Security Policy** forbids `eval`, inline scripts, remote scripts and plugins (`apps/player/csp.ts`).
- **Shares** create public links that anyone with the URL can open; the app shows the expiry (7 days by default).

## Checks you can run

```bash
bun run audit:security   # advisories, secret scan, telemetry packages, network primitives, CSP
bun run audit:licenses   # every installed package against the permissive allow list
```

## Known limitations

See `docs/engineering/implementation-report.md` ("Limitações"). In particular, native secure-store
plugins and native audio engines are not yet built or validated on real devices.
