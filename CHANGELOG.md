# Changelog

All notable changes are recorded here. The format follows Keep a Changelog; versions follow SemVer.

## [Unreleased]

### Added

- Monorepo foundation (Bun workspaces, strict TypeScript, Vitest, ESLint, Prettier).
- Typed OpenSubsonic/Navidrome client with capability negotiation, retries for idempotent reads only,
  uncertain-outcome handling for mutations, and redacted logging.
- Offline domain: media manifest, download scheduler, cache (LRU with pinned references), sync journal.
- Spotify-inspired UI: onboarding, home, search, artist/album/playlist/favorites, mini and full player,
  queue, synchronized lyrics, downloads and storage, offline mode, sharing, desktop shortcuts. pt-BR and en.
- End-to-end (Playwright) flows, responsive checks (320–1920 px), scale and resilience suites.
- License and security audit scripts; strict CSP.

### Not yet available

- Native audio engines (Android, iOS, Windows, Linux), native secure stores and installable packages:
  see `docs/engineering/implementation-report.md`.
