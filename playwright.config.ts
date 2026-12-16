import { defineConfig, devices } from '@playwright/test';

const APP_PORT = 4173;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${String(APP_PORT)}`,
    trace: 'off',
    locale: 'pt-BR',
    channel: 'chrome',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'bun tests/e2e/mock-navidrome.ts',
      port: 4533,
      reuseExistingServer: false,
    },
    {
      // The production bundle served statically: the same files the native shells package.
      command: `bun run build && bun run --cwd apps/player vite preview --port ${String(APP_PORT)} --host 127.0.0.1 --strictPort`,
      port: APP_PORT,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
