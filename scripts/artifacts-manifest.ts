/**
 * `bun run artifacts:manifest` — hashes whatever installers exist locally and writes
 * dist-artifacts/manifest.json and SHA256SUMS. Nothing is uploaded or signed. With no artifacts it says so.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  buildManifest,
  checksumFile,
  hashFile,
  targetOf,
  type ArtifactEntry,
} from './lib/manifest';

const ROOTS = [
  'apps/player/android/app/build/outputs/apk',
  'apps/player/src-tauri/target/release/bundle',
  'dist-artifacts/ios',
  'dist-artifacts/linux/bundle',
];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'tools') return []; // bundler helper binaries, not deliverables
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const artifacts: ArtifactEntry[] = [];
for (const file of ROOTS.flatMap(walk)) {
  const target = targetOf(file);
  if (target !== null) artifacts.push({ path: relative('.', file), target, ...hashFile(file) });
}

if (artifacts.length === 0) {
  console.log('No installers found: nothing to hash (platform builds were NOT RUN here).');
  process.exit(0);
}

const tool = (command: string, args: string[]): string => {
  try {
    return execFileSync(command, args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unavailable';
  }
};
const manifest = buildManifest({
  commit: tool('git', ['rev-parse', 'HEAD']),
  version: '0.1.0',
  builtWith: {
    bun: tool('bun', ['--version']),
    rustc: tool('rustc', ['--version']),
    os: process.platform,
  },
  artifacts,
});
mkdirSync('dist-artifacts', { recursive: true });
writeFileSync('dist-artifacts/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
writeFileSync('dist-artifacts/SHA256SUMS', checksumFile(manifest));
console.log(`Wrote dist-artifacts/manifest.json for ${String(artifacts.length)} artifact(s).`);
