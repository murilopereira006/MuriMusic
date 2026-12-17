# Linux usability audit · bc071ec

Evidence from the existing Debian package on Xvfb (1100 × 720 window in a 1440 × 900 display), production Chromium bundle and synthetic server. No family interviews or physical audio tests. The initial four-second native capture was blank under concurrent builds, the later capture rendered. Recheck cold start separately.

![Linux sign-in](before/native-late.png)
![Browser Home](before/home.png)

| Priority | Journey and heuristic                           | Evidence and remedy                                                                                                                                        |
| -------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | Sign in, recognition and error prevention       | Input boundaries, button affordances and spacing vanish. Vite emitted 7.9 KB of CSS with no grid columns. Register shared sources explicitly.              |
| P0       | Navigate and pause, visibility of system status | Navigation computed as block at every tested width. Player and navigation follow scrolling content. Restore the viewport grid and check actual geometry.   |
| P1       | Keyboard navigation, user control               | Skip link targets a fragment in a hash router. Focus main directly. Restore visible focus, test tab and back behavior.                                     |
| P1       | Search and play, efficiency                     | Track play glyph depends on hover. Expose it on touch. Provide transport, seek and queue in the desktop bar.                                               |
| P1       | Disconnect, error recovery                      | Home waits for the network before offering downloads. Surface Downloads from persistent navigation. Verify persistence separately from harness memory.     |
| P2       | Browse, consistency and standards               | Library centers on playlists. Albums and genres require other routes. Add shortcuts and filtering. Preserve server-backed sections and hide empty shelves. |
| P2       | Setup, match to real world and help             | Server product name and credential method compete with first entry. Use account-oriented copy and password visibility.                                     |
| P3       | Minimalism                                      | Give artwork predictable bounds, use restrained orange branding and green playback. Avoid inventing data for absent art.                                   |

WCAG 2.2 AA checks to repeat include focus visibility and order, 320px reflow, text and non-text contrast, target size, accessible names and status announcements. Existing overflow-only checks passed even with broken layout.

## Inventory

Hash routes in apps/player/src/routes.tsx use SessionGate, GlobalShortcuts, AppShell, SyncStatus and MiniPlayer. Home and album shelves lead to album and artist details. Search includes genres. Library links favorites and playlist editing. Player includes lyrics and queue. Downloads, sync and settings manage local state. See [baseline captures](before/).

Shared UI uses buttons, icon buttons, covers, album cards, track rows and actions, favorite toggles, share and confirm dialogs, radio, switch, text field, slider, skeleton, error, virtual list and write notices. Services hooks subscribe to session, preferences, downloads, player and sync. Query owns catalog requests and cancellation. Composition connects account services, secure stores, JSON storage, OpenSubsonic and native Tauri/Capacitor bridges. Browser playback is a harness. PlayerPort lacks volume and output routing. Keep engine state authoritative. See the existing engineering reports and ADRs for platform limits.
