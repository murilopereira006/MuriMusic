import type { CapacitorConfig } from '@capacitor/cli';

// Production builds load only the embedded web assets: `server.url` must never be set here.
const config: CapacitorConfig = {
  appId: 'io.murimusic.player',
  appName: 'Muri Music',
  webDir: 'dist',
  android: { allowMixedContent: false },
};

export default config;
