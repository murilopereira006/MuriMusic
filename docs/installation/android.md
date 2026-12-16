# Android

## Build (operator machine)

Needs a full JDK 21, Android SDK platform 36 and `ANDROID_HOME`. Check with `bun run preflight android`.

```bash
bun install --frozen-lockfile
bun run build:android -- --variant debug      # testing only: package id io.murimusic.player.debug
bun run build:android -- --variant release    # release
bun run artifacts:manifest
```

## Signing a release

The release is signed only when **you** export all four variables in your own shell. They are never stored in the repository:

`MURI_KEYSTORE_PATH`, `MURI_KEYSTORE_PASSWORD`, `MURI_KEY_ALIAS`, `MURI_KEY_PASSWORD`

Create the keystore yourself and keep it outside the repository (`*.jks` and `*.keystore` are git-ignored):

```bash
keytool -genkeypair -v -keystore ~/muri-release.jks -alias muri -keyalg RSA -keysize 4096 -validity 10000
```

Without all four variables the release APK is built **unsigned** and its version name ends in `-unsigned`.
It is not installable on a normal device and must not be distributed.

## Install

Copy the APK to the phone, allow "install unknown apps" for your file manager, open the APK. Always sign updates
with the **same key** and a higher `versionCode`, otherwise Android refuses the update.
The debug variant uses a different package id and installs side by side with a release.
