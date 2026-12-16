# Third-party notices

Muri Music is distributed under the MIT License (see `LICENSE`). It depends on the open-source
packages below. This list covers **direct** dependencies; `bun run audit:licenses` verifies every
installed package (including transitive ones) against a permissive allow list
(MIT, ISC, BSD-2/3-Clause, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, CC-BY-4.0, Unlicense, Zlib).

No code was copied from GPL/AGPL projects (including Feishin and Musly). The OpenSubsonic and
Navidrome behavior was implemented from the public API contract.

| Package                     | Version | License           | Use        |
| --------------------------- | ------- | ----------------- | ---------- |
| @capacitor/android          | 8.7.1   | MIT               | runtime    |
| @capacitor/app              | 8.1.2   | MIT               | runtime    |
| @capacitor/cli              | 8.7.1   | MIT               | build/test |
| @capacitor/core             | 8.7.1   | MIT               | runtime    |
| @capacitor/file-transfer    | 2.0.7   | MIT               | runtime    |
| @capacitor/filesystem       | 8.1.6   | MIT               | runtime    |
| @capacitor/ios              | 8.7.1   | MIT               | runtime    |
| @capacitor/network          | 8.0.1   | MIT               | runtime    |
| @capacitor/share            | 8.0.3   | MIT               | runtime    |
| @eslint/js                  | 10.0.1  | MIT               | build/test |
| @noble/hashes               | 2.5.0   | MIT               | runtime    |
| @playwright/test            | 1.56.1  | Apache-2.0        | build/test |
| @radix-ui/react-dialog      | 1.3.4   | MIT               | runtime    |
| @radix-ui/react-slider      | 1.6.4   | MIT               | runtime    |
| @radix-ui/react-slot        | 1.5.3   | MIT               | runtime    |
| @radix-ui/react-switch      | 1.4.4   | MIT               | runtime    |
| @tailwindcss/vite           | 4.3.5   | MIT               | runtime    |
| @tanstack/react-query       | 5.108.7 | MIT               | runtime    |
| @tanstack/react-virtual     | 3.15.0  | MIT               | runtime    |
| @tauri-apps/api             | 2.13.0  | Apache-2.0 OR MIT | runtime    |
| @tauri-apps/cli             | 2.13.1  | Apache-2.0 OR MIT | build/test |
| @testing-library/jest-dom   | 8.0.0   | MIT               | build/test |
| @testing-library/react      | 16.3.3  | MIT               | build/test |
| @testing-library/user-event | 14.6.15 | MIT               | build/test |
| @types/node                 | 24.0.0  | MIT               | build/test |
| @types/react                | 19.3.4  | MIT               | build/test |
| @types/react-dom            | 19.3.0  | MIT               | build/test |
| @vitejs/plugin-react        | 6.3.1   | MIT               | build/test |
| @vitest/coverage-v8         | 5.1.2   | MIT               | build/test |
| class-variance-authority    | 0.7.1   | Apache-2.0        | runtime    |
| clsx                        | 2.1.1   | MIT               | runtime    |
| eslint                      | 10.17.0 | MIT               | build/test |
| eslint-plugin-react-hooks   | 7.1.1   | MIT               | build/test |
| fast-check                  | 4.11.0  | MIT               | build/test |
| globals                     | 17.15.0 | MIT               | build/test |
| i18next                     | 27.2.13 | MIT               | runtime    |
| jsdom                       | 31.3.0  | MIT               | build/test |
| lucide-react                | 1.92.0  | ISC               | runtime    |
| msw                         | 3.0.11  | MIT               | build/test |
| prettier                    | 3.10.3  | MIT               | build/test |
| react                       | 19.3.1  | MIT               | runtime    |
| react-dom                   | 19.3.1  | MIT               | runtime    |
| react-i18next               | 18.0.3  | MIT               | runtime    |
| react-router                | 8.5.4   | MIT               | runtime    |
| tailwind-merge              | 3.7.3   | MIT               | runtime    |
| tailwindcss                 | 4.3.5   | MIT               | runtime    |
| typescript                  | 6.0.3   | Apache-2.0        | build/test |
| typescript-eslint           | 8.76.0  | MIT               | build/test |
| vite                        | 8.4.4   | MIT               | build/test |
| vitest                      | 5.1.2   | MIT               | build/test |
| zod                         | 4.6.7   | MIT               | runtime    |
| zustand                     | 5.1.0   | MIT               | runtime    |

## Notes

- `class-variance-authority` is Apache-2.0 and `lucide-react` is ISC; both require this attribution.
- `lightningcss` (MPL-2.0, pulled in by Tailwind CSS) is a **build-time tool**, used unmodified and not
  shipped inside the application. It is the only listed exception and is justified in
  `scripts/lib/licenses.ts`.
- Rust crates (441 in `apps/player/src-tauri/Cargo.lock`) are checked by `bun run docker:rust-audit` against the same
  allow list (plus `Unicode-3.0`). Direct audio dependencies: `rodio` (MIT/Apache-2.0) with minimp3, claxon, lewton and hound
  decoders; `ureq` and `native-tls` for HTTP. Symphonia (MPL-2.0) is deliberately **not** used.
- MPL-2.0 Rust crates that come with Tauri 2 and cannot be removed: `option-ext`, `cssparser`, `cssparser-macros`,
  `dtoa-short`, `selectors`. They are used unmodified; MPL-2.0 requires keeping their notices and making the source of
  those files available (crates.io). This is a decision for the project owner if strictly permissive licenses are required.
- `cargo audit` (advisories for crates) has not been run: the tool is not in the image yet.
- Regenerate versions with the installed lockfile (`bun.lock`) before each release.
