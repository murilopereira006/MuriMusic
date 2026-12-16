# Muri Music

**Your music. Your server. Your freedom.**

Muri Music is an open-source, cross-platform music client for Navidrome, designed to deliver a modern, Spotify-inspired listening experience while keeping you in full control of your music library.

Built for Android, iOS, Windows, and Linux, Muri Music aims to combine intuitive navigation, offline listening, advanced audio customization, and a consistent experience across devices — without subscriptions, advertisements, or unnecessary server-side dependencies.

> **Project status:** Under development. Features described in this document represent the planned product and may not be available yet.

## Features

### Music Library

- Browse artists, albums, tracks, and genres.
- Search your entire music collection.
- Create, edit, and manage playlists.
- Save favorite songs and albums.
- Discover similar tracks through Navidrome.
- Display album artwork and synchronized lyrics.
- Share albums, tracks, and playlists.

### Playback

- Native audio playback.
- Background playback.
- Lock screen media controls.
- Bluetooth media controls.
- Playback queue management.
- Shuffle and repeat modes.
- Persistent playback state.

### Offline Listening

- Download individual tracks, albums, and playlists.
- Listen without an internet connection.
- Automatic download synchronization.
- Configurable storage limits.
- Separate persistent downloads and temporary cache.
- Offline artwork and lyrics.
- Synchronize listening history and favorites after reconnecting.

Three download quality options are planned:

| Quality | Bitrate |
|---|---:|
| Economy | 96 kbps |
| Normal (default) | 128 kbps |
| High | 256 kbps |

### Advanced Audio — Roadmap

- 10-band graphic equalizer.
- Parametric equalizer.
- Custom audio presets.
- AutoEq integration.
- Device-specific audio profiles.
- ReplayGain.
- Gapless playback.
- Crossfade.
- AirPlay.
- Android Auto.
- Apple CarPlay, subject to Apple's entitlement requirements.

## Supported Platforms

| Platform | Distribution | Status |
|---|---|---|
| Android | APK | Planned |
| iOS | IPA / AltStore Classic | Planned |
| Windows | MSI / EXE | Planned |
| Linux | AppImage / DEB | Planned |

Muri Music is designed for independent distribution without requiring proprietary application stores.

iOS installation through free sideloading methods is subject to Apple's signing restrictions, including periodic signature renewal.

## Architecture

Muri Music is a standalone client that communicates directly with Navidrome through the OpenSubsonic API.

No additional backend, remote database, or intermediary application server is required.

```mermaid
flowchart TD
    UI["React + TypeScript"]
    CORE["Application Core"]

    UI --> CORE

    CORE --> API["OpenSubsonic Client"]
    CORE --> AUDIO["Native Audio Engine"]
    CORE --> OFFLINE["Offline Storage"]

    AUDIO --> IOS["iOS / Swift"]
    AUDIO --> ANDROID["Android / Kotlin"]
    AUDIO --> DESKTOP["Desktop / Rust"]

    API --> NAV["Navidrome"]
    NAV --> LIB["Music Library"]
```

The application supports connections over local networks, private VPNs, and compatible remote HTTPS endpoints.

Muri Music does not host, distribute, or provide music content. Users must provide their own Navidrome server and music library.

## Technology Stack

| Technology | Purpose |
|---|---|
| React | Shared user interface |
| TypeScript | Application logic |
| Capacitor | Android and iOS applications |
| Tauri | Windows and Linux applications |
| Rust | Desktop native integration |
| Swift | iOS native integration |
| Kotlin | Android native integration |
| Android Media3 | Android audio playback |
| Vite | Build tooling |
| Bun | Package management and workspaces |
| Tailwind CSS | Styling |
| shadcn/ui | UI components |
| Zustand | Application state |
| TanStack Query | Server state and caching |
| Zod | Runtime validation |
| OpenSubsonic | Music server communication |

## Getting Started

### Prerequisites

- A running [Navidrome](https://www.navidrome.org/) instance.
- A Navidrome user account.
- Network access to your server.
- A compatible device.

A VPN such as WireGuard may be used to securely access your server outside your local network.

Installation instructions and downloadable application packages will be available as development progresses.

## Development

Muri Music follows a modular architecture with a shared application core and platform-specific adapters.

The project prioritizes:

- Test-driven development (TDD).
- SOLID principles.
- Clean, maintainable code.
- Strict TypeScript configuration.
- Separation of concerns.
- Secure credential management.
- Accessibility.
- Automated testing.
- Dependency and license auditing.
- Conventional Commits.

### Testing

The planned testing strategy includes:

| Tool | Purpose |
|---|---|
| Vitest | Unit testing |
| fast-check | Property-based testing |
| React Testing Library | Component testing |
| MSW | API contract testing |
| Playwright | End-to-end testing |
| XCTest | iOS native testing |
| JUnit | Android native testing |
| Cargo Test | Rust testing |

## Roadmap

### Phase 1 — Foundation

- [ ] Initialize the application and development environment.
- [ ] Establish shared architecture and design system.
- [ ] Validate native audio playback.
- [ ] Validate cross-platform builds.

### Phase 2 — Music Experience

- [ ] OpenSubsonic API integration.
- [ ] Authentication and secure credential storage.
- [ ] Music library navigation.
- [ ] Search and discovery.
- [ ] Playlists and favorites.
- [ ] Native audio player.
- [ ] Synchronized lyrics.

### Phase 3 — Offline Listening

- [ ] Download manager.
- [ ] Audio quality settings.
- [ ] Persistent offline library.
- [ ] Intelligent cache management.
- [ ] Offline playback.
- [ ] Deferred synchronization.

### Phase 4 — Public Release

- [ ] Cross-platform installers.
- [ ] Accessibility improvements.
- [ ] Performance optimization.
- [ ] Security and license audits.
- [ ] Independent black-box validation.
- [ ] Installation documentation.
- [ ] Version 1.0.0.

### Phase 5 — Advanced Audio

- [ ] Graphic equalizer.
- [ ] Parametric equalizer.
- [ ] AutoEq integration.
- [ ] ReplayGain.
- [ ] Gapless playback.
- [ ] Crossfade.
- [ ] Automotive integrations.

## Privacy and Security

Your music and personal data belong to you.

Muri Music is designed around the following principles:

- No advertisements.
- No tracking.
- No mandatory telemetry.
- No external accounts.
- No proprietary cloud dependencies.
- No collection of listening history by the application maintainers.
- Secure local credential storage.
- Direct communication with your configured music server.

## Internationalization

Initial language support:

- English (en-US).
- Brazilian Portuguese (pt-BR).

Community translations are welcome.

## Contributing

Contributions, bug reports, translations, and feature suggestions are welcome.

Contributors are encouraged to follow the existing architecture, write automated tests, respect licensing requirements, and use Conventional Commits.

Examples:

```text
feat(player): implement playback queue
fix(offline): prevent duplicate downloads
refactor(api): simplify response parsing
chore(deps): update dependencies
```

## Acknowledgements

Muri Music is made possible by the open-source ecosystem and projects such as:

- [Navidrome](https://github.com/navidrome/navidrome)
- [OpenSubsonic](https://opensubsonic.netlify.app/)
- [React](https://react.dev/)
- [Capacitor](https://capacitorjs.com/)
- [Tauri](https://tauri.app/)
- [AutoEq](https://github.com/jaakkopasanen/AutoEq)

Muri Music is an independent project and is not affiliated with Navidrome, Spotify, Apple, or Google.

## License

This project is licensed under the [MIT License](LICENSE).

Third-party dependencies retain their respective licenses.

---

**Your music. Your server. Your freedom.**

Built with care for people who want to own their listening experience.
