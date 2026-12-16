# Data, updates and rollback

## What is stored on the device

- **Credentials**: platform secure store only.
- **Settings and offline metadata**: JSON files with a schema version, written atomically.
- **Downloaded audio**: app-private storage, listed in the media manifest.

## Updating

There is no automatic update. Install the new package over the old one using the same signing identity and
package id (see each platform page). Downloads and settings are kept. Never test an update on data you cannot lose.

## Rollback

Keep the previous installer and its `SHA256SUMS`. Before updating, copy the app data directory if the platform allows it.
Do **not** install an older version over a newer one when the stored schema version is newer: the app refuses to open
data from a future schema and will not downgrade it, so reinstall from scratch (downloads are re-fetched from your server).

## Uninstalling

Removing the app deletes its private storage, including downloads. Your Navidrome server and library are untouched.
