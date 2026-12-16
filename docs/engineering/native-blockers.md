# Native work not completed (S23–S28) and environment blockers

| Item                                                             | Plan          | Status         | Why                                                                     |
| ---------------------------------------------------------------- | ------------- | -------------- | ----------------------------------------------------------------------- |
| Android audio engine (Media3, foreground service, media session) | S23–S24       | **BLOCKED**    | no JDK 21 / Android SDK 36; `bun run preflight android` reports BLOCKED |
| iOS audio engine (AVPlayer, remote commands, interruptions)      | S25–S26       | **NOT RUN**    | no macOS/Xcode                                                          |
| Desktop audio engine and system controls (Rust, Tauri)           | S27–S28       | **BLOCKED**    | no Rust toolchain, therefore no `Cargo.lock`                            |
| `MuriSecureStore` native plugin (Keystore, Keychain)             | S09 follow-up | **BLOCKED**    | same toolchains                                                         |
| Tauri secure-store commands (Credential Manager, Secret Service) | S09 follow-up | **BLOCKED**    | no Rust                                                                 |
| Native file system and resumable transfer adapters               | S30 follow-up | **BLOCKED**    | same toolchains; web harness uses `LocalStorageFileSystem`              |
| Capacitor Android adaptive launcher icons                        | S03           | pending        | default placeholders remain                                             |
| `CapacitorHttp` / Tauri HTTP plugin                              | —             | not enabled    | CORS applies in those webviews until enabled                            |
| Cleartext HTTP on phones                                         | ADR 0011      | not configured | needs Android network security config and iOS ATS exception             |

No native source was written for these items: unbuilt and untested native code would only look like progress.
The TypeScript contract they must satisfy is in `packages/audio/src/audio-engine.ts` (`AudioEngine`) and
`packages/platform/src/secure-store.ts`. A native implementer should start from those interfaces and the state-machine tests.
