# Linux (x86_64)

Build on Linux with Rust 1.92 and the WebKitGTK 4.1 packages listed in `docs/engineering/toolchains.md`.

```bash
bun run build:desktop     # AppImage and DEB
bun run artifacts:manifest
```

- **AppImage**: `chmod +x Muri*.AppImage && ./Muri*.AppImage`.
- **DEB**: `sudo apt install ./muri-music_0.1.0_amd64.deb` (Debian/Ubuntu with WebKitGTK 4.1, e.g. Ubuntu 22.04+).
- Secure storage uses the Secret Service (GNOME Keyring or KWallet). Without one, sign-in cannot be remembered.

The target distribution and dependency versions must be recorded when a real build is validated; none has been yet.
