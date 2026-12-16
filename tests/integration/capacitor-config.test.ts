import { describe, expect, it } from 'vitest';
import config from '../../apps/player/capacitor.config';

describe('capacitor configuration', () => {
  it('uses the stable application identity', () => {
    expect(config.appId).toBe('io.murimusic.player');
    expect(config.appName).toBe('Muri Music');
  });

  it('loads only embedded assets and never a remote server', () => {
    expect(config.webDir).toBe('dist');
    expect(config.server?.url).toBeUndefined();
    expect(config.server?.cleartext).not.toBe(true);
  });
});
