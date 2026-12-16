# Installing Muri Music

Muri Music is distributed as files you install yourself. There is no store listing and no automatic
remote update in this version. Every platform status below is the **honest state of this repository**:

| Platform | Artifact                               | Status in this repository                                     |
| -------- | -------------------------------------- | ------------------------------------------------------------- |
| Android  | APK (`app-release.apk`, signed by you) | **NOT RUN** — no JDK 21 / Android SDK 36 on the build machine |
| iOS      | unsigned `.ipa` for AltStore           | **NOT RUN** — needs macOS + Xcode                             |
| Windows  | NSIS `.exe` / MSI                      | **NOT RUN** — no Rust toolchain on the build machine          |
| Linux    | AppImage / DEB (x86_64)                | **NOT RUN** — no Rust toolchain on the build machine          |

The web bundle (`bun run build`) and the test suites (unit, integration, Playwright E2E) were run.
Native playback engines, secure-store plugins and device validation are **not** done; see
`docs/engineering/implementation-report.md`.

Before building anything, run `bun run preflight` to see what your machine can build.
After building, `bun run artifacts:manifest` writes SHA-256 sums to `dist-artifacts/`; compare them before installing.

- [Android](android.md) · [iOS (AltStore)](ios-altstore.md) · [Windows](windows.md) · [Linux](linux.md)
- [Data, updates and rollback](updates-and-rollback.md)

## Server requirements

A Navidrome server (OpenSubsonic API). Use `https://`. Plain `http://` is accepted only after an explicit
per-login consent and, on mobile, additionally needs a platform network configuration that is **not** included
yet (Android cleartext policy, iOS App Transport Security exception); treat HTTP as unsupported on phones for now.
