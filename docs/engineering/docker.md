# Containerized development

The host needs only **Docker and Docker Compose**. Rust, Java, Gradle, the Android SDK and the Tauri libraries
are never installed on the host; each lives in its own image. Source is bind-mounted, caches live in named volumes.

## Services (all behind profiles; nothing starts with a bare `docker compose up`)

| Service                                    | Profile          | Base image                                               | Contains                                                                                                      |
| ------------------------------------------ | ---------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `frontend`                                 | `frontend`, `ci` | `mcr.microsoft.com/playwright:v1.56.1-noble` + Bun 1.4.5 | Bun, TypeScript, Vite, Vitest, ESLint, Prettier, Playwright + bundled browsers                                |
| `linux-builder`                            | `linux`, `ci`    | `ubuntu:22.04` (glibc 2.35)                              | Rust 1.92.0 (rustup pinned by SHA-256), Cargo, clippy, rustfmt, Tauri 2 deps, WebKitGTK 4.1, GTK 3, ALSA, Bun |
| `android-builder`                          | `android`        | `ubuntu:22.04` + Temurin 21.0.5                          | JDK 21, SDK platform 36, build-tools 36.0.0, cmdline-tools 11076708 (SHA-256 pinned), Gradle wrapper, Bun     |
| `music-seed` → `navidrome` → `integration` | `integration`    | `deluan/navidrome:0.58.5`                                | real Navidrome on an internal network, generated fictional music, test-only credentials                       |

Design rules: pinned versions (no `latest`), runs as the host UID/GID, `cap_drop: ALL`, no privileged mode, no Docker
socket mount, no secrets in images, ports never published (Navidrome uses `expose` only), telemetry and external
lookups disabled in Navidrome, caches (`bun-cache`, `cargo-cache`, `cargo-target`, `gradle-cache`) in named volumes.
`no-new-privileges` is intentionally omitted: it makes `exec` fail under the snap Docker AppArmor profile on this host.

## Commands

```bash
bun run docker:setup        # build the frontend image, install dependencies
bun run docker:lint         # eslint + prettier --check
bun run docker:typecheck
bun run docker:test         # unit, component and property tests (fast-check is part of this suite)
bun run docker:coverage
bun run docker:e2e          # Playwright against the production bundle
bun run docker:integration  # real Navidrome: auth, search, favorites, playlists, stream, transcode, download, sync
bun run docker:audit        # licenses + security
bun run docker:rust-test    # cargo fmt --check, clippy -D warnings, cargo test
bun run docker:linux        # AppImage + DEB into dist-artifacts/linux
bun run docker:kotlin-test  # JUnit + Android Lint   (needs the android image)
bun run docker:android      # debug APK              (needs the android image)
bun run docker:artifacts    # SHA-256 manifest
bun run docker:check        # everything above that is available
bun run docker:clean        # removes containers, networks and cache volumes of this project only
```

Without Bun on the host: `sh docker/scripts/dev.sh <task>`.

## Android image and the SDK license

Building the Android image means accepting the Android SDK License. That decision stays with you:

```bash
export ANDROID_SDK_LICENSE=accepted   # after reading https://developer.android.com/studio/terms
docker compose --profile android build android-builder
```

Release signing inputs (`MURI_KEYSTORE_PATH`, `MURI_KEYSTORE_PASSWORD`, `MURI_KEY_ALIAS`, `MURI_KEY_PASSWORD`) come from
your shell at run time. Mount the keystore from outside the repository; never copy it into an image.
Instrumented tests and physical-device checks are not part of the container and are recorded separately.

## iOS and Windows

iOS cannot be built in a Linux container (Xcode needs macOS); Windows installers need the MSVC toolchain.
See `docs/engineering/cross-platform-builds.md`.
