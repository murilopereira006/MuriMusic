import { describe, expect, it } from 'vitest';
import { buildManifest, checksumFile, sha256Of, targetOf } from './manifest';

describe('manifest', () => {
  it('hashes with SHA-256', () => {
    expect(sha256Of(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('recognizes only deliverable file types', () => {
    expect(targetOf('x/app-debug.apk')).toBe('android');
    expect(targetOf('MuriMusic-0.1.0-unsigned.ipa')).toBe('ios');
    expect(targetOf('bundle/nsis/Muri Music_0.1.0_x64-setup.exe')).toBe('windows');
    expect(targetOf('bundle\\msi\\a.msi')).toBe('windows');
    expect(targetOf('bundle/appimage/Muri.AppImage')).toBe('linux');
    expect(targetOf('bundle/deb/muri.deb')).toBe('linux');
    expect(targetOf('notes.txt')).toBeNull();
    expect(targetOf('libfoo.so')).toBeNull();
  });

  it('is deterministic and sorted, and renders sha256sum lines', () => {
    const a = { path: 'b.apk', target: 'android', sizeBytes: 2, sha256: 'bb' };
    const b = { path: 'a.deb', target: 'linux', sizeBytes: 1, sha256: 'aa' };
    const one = buildManifest({
      commit: 'c',
      version: '0.1.0',
      builtWith: { bun: '1.4.5' },
      artifacts: [a, b],
    });
    const two = buildManifest({
      commit: 'c',
      version: '0.1.0',
      builtWith: { bun: '1.4.5' },
      artifacts: [b, a],
    });
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    expect(one.artifacts.map((x) => x.path)).toEqual(['a.deb', 'b.apk']);
    expect(checksumFile(one)).toBe('aa  a.deb\nbb  b.apk\n');
  });
});
