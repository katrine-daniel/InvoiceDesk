import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run the built API and web app against a real PostgreSQL database.
 * Before running: build everything (`npm run build`), apply the migrations, and set
 * DATABASE_URL and JWT_SECRET. Set E2E_REUSE_SERVERS=1 to use servers you already started.
 */
const apiPort = Number(process.env.E2E_API_PORT ?? 4100);
const webPort = Number(process.env.E2E_WEB_PORT ?? 3100);
const webUrl = `http://localhost:${webPort}`;
const apiUrl = `http://localhost:${apiPort}/api`;
const reuseExistingServer = process.env.E2E_REUSE_SERVERS === '1';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: webUrl,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
  webServer: [
    {
      name: 'api',
      command: 'node apps/api/dist/main.js',
      cwd: '..',
      url: `${apiUrl}/health`,
      reuseExistingServer,
      timeout: 60_000,
      env: {
        PORT: String(apiPort),
        WEB_ORIGIN: webUrl,
        RATE_LIMIT_ENABLED: 'false',
        LOG_LEVEL: 'warn',
      },
    },
    {
      name: 'web',
      command: `npm run start -w @invoicedesk/web -- --port ${webPort}`,
      cwd: '..',
      url: `${webUrl}/login`,
      reuseExistingServer,
      timeout: 120_000,
      env: { INVOICEDESK_API_URL: apiUrl },
    },
  ],
});
