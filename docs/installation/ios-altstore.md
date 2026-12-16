# iOS (AltStore sideloading)

Building needs macOS with Xcode 16+. There is no way to produce a valid iOS build on Linux or Windows.

```bash
bun run build:ios        # produces dist-artifacts/ios/MuriMusic-0.1.0-unsigned.ipa
bun run artifacts:manifest
```

The `.ipa` is **unsigned on purpose** (`Payload/App.app` zipped). Nothing in this repository fakes a signed export.

## Install with AltStore

1. Install AltServer on a computer and AltStore on the device (see the AltStore FAQ).
2. Open AltStore → "My Apps" → "+" and pick the `.ipa`. AltStore re-signs it with **your** Apple ID.
3. With a free Apple ID the signature lasts **7 days**: AltStore must refresh it before it expires.
   An expired signature can stop the app from opening even offline; downloads stay on the device and work again after a refresh.
4. Keep the bundle id (`io.murimusic.player`) stable. A different team prefix or Apple ID may install it as a new app
   and lose its data, so update with the same method and account.
