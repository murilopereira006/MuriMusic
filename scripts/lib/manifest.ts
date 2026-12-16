import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface ArtifactEntry {
  readonly path: string;
  readonly target: string;
  readonly sizeBytes: number;
  readonly sha256: string;
}

export interface ArtifactManifest {
  readonly schema: 1;
  readonly commit: string;
  readonly version: string;
  readonly builtWith: Readonly<Record<string, string>>;
  readonly artifacts: readonly ArtifactEntry[];
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function hashFile(path: string): { sizeBytes: number; sha256: string } {
  const bytes = readFileSync(path);
  return { sizeBytes: bytes.byteLength, sha256: sha256Of(bytes) };
}

/** Maps a produced file to the platform it was built for; null when it is not a deliverable. */
export function targetOf(path: string): string | null {
  const normalized = path.replaceAll('\\', '/');
  if (/\.apk$/.test(normalized)) return 'android';
  if (/\.ipa$/.test(normalized)) return 'ios';
  if (/\.(exe|msi)$/.test(normalized)) return 'windows';
  if (/\.(AppImage|deb)$/.test(normalized)) return 'linux';
  return null;
}

/** Entries are sorted so the same inputs always yield the same manifest text. */
export function buildManifest(input: {
  readonly commit: string;
  readonly version: string;
  readonly builtWith: Readonly<Record<string, string>>;
  readonly artifacts: readonly ArtifactEntry[];
}): ArtifactManifest {
  return {
    schema: 1,
    commit: input.commit,
    version: input.version,
    builtWith: input.builtWith,
    artifacts: [...input.artifacts].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** `sha256sum`-compatible text, one line per artifact. */
export function checksumFile(manifest: ArtifactManifest): string {
  return manifest.artifacts.map((a) => `${a.sha256}  ${a.path}`).join('\n') + '\n';
}
