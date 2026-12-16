export type Platform = 'web' | 'android' | 'ios' | 'windows' | 'linux';
export type CheckStatus = 'ok' | 'missing' | 'outdated';

export interface Requirement {
  readonly id: string;
  readonly platforms: readonly Platform[];
  readonly command: string;
  readonly args: readonly string[];
  /** Minimum accepted version, compared numerically. */
  readonly minVersion: string;
  readonly hint: string;
}

/** Toolchain pins. Keep in sync with docs/engineering/toolchains.md. */
export const REQUIREMENTS: readonly Requirement[] = [
  {
    id: 'bun',
    platforms: ['web', 'android', 'ios', 'windows', 'linux'],
    command: 'bun',
    args: ['--version'],
    minVersion: '1.4.5',
    hint: 'https://bun.sh',
  },
  {
    id: 'jdk (javac)',
    platforms: ['android'],
    command: 'javac',
    args: ['-version'],
    minVersion: '21',
    hint: 'Install a full JDK 21 (not only a JRE)',
  },
  {
    id: 'rustc',
    platforms: ['windows', 'linux'],
    command: 'rustc',
    args: ['--version'],
    minVersion: '1.88.0',
    hint: 'https://rustup.rs (see src-tauri/rust-toolchain.toml)',
  },
  {
    id: 'cargo',
    platforms: ['windows', 'linux'],
    command: 'cargo',
    args: ['--version'],
    minVersion: '1.88.0',
    hint: 'installed with rustup',
  },
  {
    id: 'xcodebuild',
    platforms: ['ios'],
    command: 'xcodebuild',
    args: ['-version'],
    minVersion: '16',
    hint: 'macOS with Xcode 16 or newer',
  },
];

/** Extracts the first dotted version number in a tool's output. */
export function parseVersion(output: string): string | null {
  return /(\d+(?:\.\d+){0,3})/.exec(output)?.[1] ?? null;
}

export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function statusFor(output: string | null, minVersion: string): CheckStatus {
  if (output === null) return 'missing';
  const found = parseVersion(output);
  if (found === null) return 'missing';
  return compareVersions(found, minVersion) >= 0 ? 'ok' : 'outdated';
}

export type PlatformStatus = 'READY' | 'BLOCKED';

/** A platform is READY only when each of its requirements is ok. Never inferred from partial data. */
export function platformStatus(
  platform: Platform,
  results: ReadonlyMap<string, CheckStatus>,
): PlatformStatus {
  const needed = REQUIREMENTS.filter((r) => r.platforms.includes(platform));
  return needed.every((r) => results.get(r.id) === 'ok') ? 'READY' : 'BLOCKED';
}
