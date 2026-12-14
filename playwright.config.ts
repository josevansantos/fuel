import { defineConfig, devices } from '@playwright/test';

// Runs against the production server (API + built SPA) with a throwaway
// database, so `npm run test:e2e` builds first.
const PORT = 4180;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
    viewport: { width: 1600, height: 1000 },
  },
  projects: [
    {
      name: 'chromium',
      // PW_CHANNEL=chrome uses the installed Google Chrome instead of
      // Playwright's own download (npx playwright install chromium).
      use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 }, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'rm -f data/e2e.db data/e2e.db-wal data/e2e.db-shm && node --import tsx server/index.ts',
        env: { PORT: String(PORT), FUEL_DB_PATH: './data/e2e.db', FUEL_STATIC_ROOT: './dist' },
        url: `http://127.0.0.1:${PORT}/api/health`,
        reuseExistingServer: false,
        timeout: 60_000,
      },
});
