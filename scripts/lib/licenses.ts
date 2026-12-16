/** Licenses accepted for dependencies shipped or used to build Muri Music (MIT-compatible, permissive). */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'CC-BY-4.0',
  'Python-2.0',
  'Unlicense',
  'Unicode-3.0',
  'Zlib',
]);

/** Licenses that are never acceptable here, whatever the rest of an expression says. */
const FORBIDDEN = /\b(A?GPL|LGPL|SSPL|BUSL|Commons-Clause|CC-BY-NC|EUPL)/i;

export type LicenseVerdict =
  { readonly status: 'allowed' } | { readonly status: 'rejected'; readonly reason: string };

/**
 * Evaluates an SPDX expression. `OR` needs one allowed alternative; `AND` needs all of them.
 * Parentheses are supported one level deep, which covers what appears in practice.
 */
export function evaluateLicense(expression: string | undefined): LicenseVerdict {
  if (expression === undefined || expression.trim() === '') {
    return { status: 'rejected', reason: 'missing license field' };
  }
  // `X WITH LLVM-exception` only widens X, so the base license decides.
  const normalized = expression
    .replace(/\s+WITH\s+[\w.-]+/gi, '')
    .replace(/[()]/g, ' ')
    .trim();
  const orGroups = normalized.split(/\s+OR\s+/i).map((group) => group.trim());
  for (const group of orGroups) {
    const ids = group.split(/\s+AND\s+/i).map((id) => id.trim());
    if (ids.every((id) => ALLOWED_LICENSES.has(id))) return { status: 'allowed' };
  }
  if (FORBIDDEN.test(expression)) {
    return { status: 'rejected', reason: `copyleft or restricted license: ${expression}` };
  }
  return { status: 'rejected', reason: `license not on the allow list: ${expression}` };
}

export interface PackageManifest {
  readonly name?: string;
  readonly version?: string;
  readonly license?: string | { readonly type?: string };
  readonly licenses?: readonly { readonly type?: string }[];
}

export function licenseOf(manifest: PackageManifest): string | undefined {
  if (typeof manifest.license === 'string') return manifest.license;
  if (manifest.license?.type !== undefined) return manifest.license.type;
  const types = manifest.licenses?.flatMap((l) => (l.type === undefined ? [] : [l.type]));
  return types === undefined || types.length === 0 ? undefined : types.join(' OR ');
}

/**
 * Build-time tools under a file-level (weak) copyleft license. They run unmodified during the build,
 * no part of them is copied into the shipped bundle, and MPL-2.0 obligations attach only to modified
 * files of the tool itself. Each exception needs a written reason.
 */
export const BUILD_TOOL_EXCEPTIONS: Readonly<Record<string, string>> = {
  lightningcss:
    'MPL-2.0 CSS compiler used by Tailwind at build time; unmodified, not bundled into the app',
  'lightningcss-linux-x64-gnu': 'platform binary of lightningcss (see above)',
  'lightningcss-darwin-arm64': 'platform binary of lightningcss (see above)',
  'lightningcss-darwin-x64': 'platform binary of lightningcss (see above)',
  'lightningcss-win32-x64-msvc': 'platform binary of lightningcss (see above)',
  'lightningcss-linux-arm64-gnu': 'platform binary of lightningcss (see above)',
  // Rust crates pulled in by Tauri 2 itself (cannot be removed without dropping the shell). All MPL-2.0,
  // used unmodified; MPL-2.0 only requires keeping notices and offering the source of those files.
  'option-ext':
    'MPL-2.0 transitive of Tauri (dirs-sys); unmodified; may be linked into the desktop binary',
  cssparser: 'MPL-2.0 transitive of tauri-utils (HTML/CSP processing at build time); unmodified',
  'cssparser-macros': 'MPL-2.0 transitive of tauri-utils; unmodified',
  'dtoa-short': 'MPL-2.0 transitive of tauri-utils; unmodified',
  selectors: 'MPL-2.0 transitive of tauri-utils; unmodified',
};

export function exceptionFor(name: string, license: string | undefined): string | undefined {
  return license === 'MPL-2.0' ? BUILD_TOOL_EXCEPTIONS[name] : undefined;
}
