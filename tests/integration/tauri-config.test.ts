import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const tauriDir = join(__dirname, '../../apps/player/src-tauri');
const readJson = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(tauriDir, path), 'utf8')) as Record<string, unknown>;

interface TauriConfig {
  identifier: string;
  app: { security: { csp: string | null } };
  build: { frontendDist: string };
}
const config = readJson('tauri.conf.json') as unknown as TauriConfig;

describe('tauri configuration', () => {
  it('uses the stable application identifier', () => {
    expect(config.identifier).toBe('io.murimusic.player');
  });

  it('ships a restrictive content security policy', () => {
    const csp = config.app.security.csp;
    expect(csp).not.toBeNull();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it('serves the embedded web build', () => {
    expect(config.build.frontendDist).toBe('../dist');
  });

  it('grants no shell, filesystem or http capability to the webview', () => {
    const capabilityFiles = readdirSync(join(tauriDir, 'capabilities'));
    expect(capabilityFiles.length).toBeGreaterThan(0);
    for (const file of capabilityFiles) {
      const capability = readJson(join('capabilities', file)) as { permissions: string[] };
      for (const permission of capability.permissions) {
        expect(permission).not.toMatch(/^(shell|fs|http|process|opener):/);
      }
    }
  });

  it('does not depend on the shell plugin', () => {
    const cargo = readFileSync(join(tauriDir, 'Cargo.toml'), 'utf8');
    expect(cargo).not.toContain('tauri-plugin-shell');
  });
});

describe('content security policy source of truth', () => {
  it('keeps tauri.conf.json identical to the shared policy', async () => {
    const { TAURI_CSP } = await import('../../apps/player/csp');
    expect(config.app.security.csp).toBe(TAURI_CSP);
  });

  it('never allows eval, remote scripts or plugins', async () => {
    const { META_CSP } = await import('../../apps/player/csp');
    expect(META_CSP).toContain("script-src 'self';");
    expect(META_CSP).not.toContain("'unsafe-eval'");
    expect(META_CSP).toContain("object-src 'none'");
    expect(META_CSP).not.toContain('frame-ancestors');
  });
});
