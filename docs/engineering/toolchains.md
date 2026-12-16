# Toolchains and platform prerequisites (B01)

Versions are pinned so a build can be repeated. `bun run preflight [platform]` checks the machine and prints
`READY` or `BLOCKED` per platform. It never guesses: a missing tool means that platform's build was **NOT RUN**.

| Tool          | Pin                                       | Used by                          | Notes                                                            |
| ------------- | ----------------------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| Bun           | 1.4.5 (`packageManager`)                  | all                              | `bun install --frozen-lockfile`; `bun.lock` is committed         |
| Node.js       | 22 LTS                                    | Playwright runner, Capacitor CLI |                                                                  |
| TypeScript    | 6.0.3                                     | all                              | strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` |
| JDK           | 21 (full JDK, `javac`)                    | Android                          |                                                                  |
| Android SDK   | platform 36, build-tools matching AGP     | Android                          | `ANDROID_HOME` must point to it; minSdk 24                       |
| Gradle        | wrapper (`gradle-wrapper.properties`)     | Android                          | wrapper jar is committed                                         |
| Rust          | 1.92.0 (`src-tauri/rust-toolchain.toml`)  | Windows, Linux                   | MSVC target on Windows                                           |
| Tauri CLI     | 2.13.1                                    | Windows, Linux                   |                                                                  |
| WebView       | WebView2 (Windows), WebKitGTK 4.1 (Linux) | desktop                          |                                                                  |
| Xcode         | 16+ on macOS                              | iOS                              | not available without Apple hardware                             |
| Google Chrome | stable                                    | `bun run test:e2e`               | Playwright uses `channel: 'chrome'`, no browser download         |

## Linux packages for Tauri (Debian/Ubuntu)

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

## Status on the machine that produced this repository

Measured with `bun run preflight`: Bun and web are ready; Android, iOS, Windows and Linux are **BLOCKED**
(no Rust toolchain, no Xcode, no JDK 21 / Android SDK 36). See the implementation report for per-platform status.
