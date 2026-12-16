# Containerized builds

Docker provides pinned toolchains without installing Rust or the WebKitGTK packages on the host.

## Linux desktop (AppImage + DEB) — BUILT

```bash
docker build -f docker/linux-desktop.Dockerfile -t muri-linux-desktop:local .
mkdir -p dist-artifacts/linux
docker run --rm -v "$PWD/dist-artifacts/linux:/out" muri-linux-desktop:local sh -c \
  'bun run build:desktop; rc=$?; cp -r apps/player/src-tauri/target/release/bundle /out/; cp apps/player/src-tauri/Cargo.lock /out/; exit $rc'
bun run artifacts:manifest
```

Base images: `oven/bun:1.4.5` and `rust:1.92-bookworm`. Rust 1.88 failed: the resolved Tauri/GTK crates require 1.92.
A full build takes about 5 minutes. The result was **built** but **not launched** (no display, no smoke test), so it is not "TESTED".

Files written by the container belong to root; use `sudo chown -R "$USER" dist-artifacts` if you need to delete them.

## Not containerized

- **Android** needs the Android SDK (Google license acceptance) and JDK 21: not built here.
- **iOS** needs macOS/Xcode and cannot run in a Linux container.
- **Windows** installers need the MSVC toolchain on Windows.
