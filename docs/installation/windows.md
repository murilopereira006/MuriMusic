# Windows

Build on Windows with the Rust MSVC toolchain and WebView2 (`bun run preflight windows`).

```bash
bun run build:desktop     # NSIS .exe and MSI
bun run artifacts:manifest
```

Installers are **unsigned**, so SmartScreen may warn. Verify the SHA-256 against `SHA256SUMS`, then choose
"More info → Run anyway" only for a file whose hash matches. Do not disable SmartScreen.
Installing a newer version over an older one keeps your settings and downloads (same identifier `io.murimusic.player`).
