# Cross-platform builds: what Docker can and cannot do

Docker runs Linux containers. That decides what can be built without installing anything on the host.

| Target                 | Built in Docker?                                          | Where it is built                                          |
| ---------------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| Web / TypeScript tests | Yes (`frontend`)                                          | `bun run docker:test`                                      |
| Linux AppImage + DEB   | Yes (`linux-builder`, Ubuntu 22.04, glibc 2.35)           | `bun run docker:linux`                                     |
| Android debug APK      | Yes (`android-builder`), after you accept the SDK license | `bun run docker:android`                                   |
| iOS IPA                | **No**                                                    | macOS with Xcode (`bun run build:ios`, workflow job `ios`) |
| Windows installer      | **Not reliably**                                          | Windows with MSVC (workflow job `desktop`, `windows-2022`) |

## iOS

Xcode, the iOS SDK and the Swift toolchain with AVFoundation exist only on macOS and cannot legally or
technically run in a Linux container. What is done instead:

- `apps/player/ios/MuriAudioCore` holds the Foundation-only queue/state machine. Its 16 XCTest cases run on
  Linux in a container (`bun run docker:swift-core`), so the _logic_ is tested. They do not test AVFoundation.
- `apps/player/ios/App/App/Audio/*.swift` (AVPlayer, audio session, interruptions, route changes, remote
  commands, Now Playing, the Capacitor plugin) is **written but never compiled**. Treat it as untested until it
  builds and plays on a Mac and a device.
- The `ios` job in `.github/workflows/build.yml` (manual, `workflow_dispatch` only) runs the XCTest suite and
  `bun run build:ios` on `macos-15`. It has not been run.

### Generating the IPA and installing with AltStore Classic

1. On a Mac with Xcode: `bun install && bun run build:ios`. The result is an **unsigned** IPA in `dist-artifacts/ios/`.
2. Install AltServer on the Mac (or Windows) and AltStore on the iPhone, signed in with _your own_ Apple ID.
3. In AltStore: My Apps → `+` → choose the IPA. AltStore re-signs it with your free certificate.
4. Free certificates expire after 7 days: keep AltServer reachable on the same network so AltStore can refresh.

No Apple credentials are stored in this repository or requested by any script.

### Physical validation (iOS)

Play over Wi-Fi and cellular; lock the screen (audio continues); take a phone call (pause, resume after);
unplug headphones / disconnect Bluetooth (pause); use lock-screen and Control Center controls; kill and relaunch
(queue restored paused). Record the result per item.

## Windows

Cross-compiling the Tauri app from Linux needs the `x86_64-pc-windows-msvc` target, the Windows SDK headers and
`link.exe`. Microsoft's licence does not allow redistributing those in a public image, and the unofficial
alternative (`cargo-xwin`) downloads them at build time and produces installers that Tauri's own documentation
labels experimental and does not support for NSIS signing and WebView2 bootstrapping. Because that path is not
reliable, **no Windows build is attempted in Docker**.

What exists instead is the `desktop` job on `windows-2022` in `.github/workflows/build.yml` (manual). It has not
been run, so the Windows build is **not validated**. To build locally on Windows: install Rust 1.92.0 (MSVC),
Bun 1.4.5 and the Visual Studio Build Tools, then `bun install && bun run build:desktop`.

The desktop audio engine's decoders are pure Rust, but its output uses WASAPI through `cpal`; it has not run on
Windows.
