import { defineConfig } from 'vitest/config';

const shared = { globals: false, restoreMocks: true } as const;

/** Real Navidrome, only inside the compose `integration` profile (NAVIDROME_URL is set there). */
const live = process.env['NAVIDROME_URL']
  ? [
      {
        test: {
          ...shared,
          name: 'live',
          environment: 'node',
          include: ['tests/live/**/*.test.ts'],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ]
  : [];

export default defineConfig({
  test: {
    projects: [
      ...live,
      {
        test: {
          ...shared,
          name: 'node',
          environment: 'node',
          include: ['{packages,apps,tests,scripts,docker}/**/*.test.ts'],
          exclude: ['tests/e2e/**', 'tests/live/**', '**/node_modules/**'],
        },
      },
      {
        test: {
          ...shared,
          name: 'dom',
          environment: 'jsdom',
          include: ['{packages,apps}/**/*.test.tsx'],
          setupFiles: ['./tests/setup-dom.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary', 'lcov'],
      include: ['packages/*/src/**/*.{ts,tsx}', 'apps/player/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', '**/index.ts'],
    },
  },
});
