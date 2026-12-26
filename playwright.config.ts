import { defineConfig, devices } from '@playwright/test';

// Browser tests against the production build (`npm run test:e2e` makes it first). Each test file serves dist/ with a
// plain static web server of its own. They use Chromium from `npx playwright install chromium`; E2E_CHANNEL runs an
// installed browser instead, for example msedge or chrome.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    locale: 'en-GB',
    timezoneId: 'Europe/Helsinki',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}) },
    },
  ],
});
