import { defineConfig } from '@playwright/test';
const port = Number(process.env.FRESH_PORT || 49184);
const localTLS = process.env.FRESH_TEST_HTTPS === '1';
const baseURL = (localTLS ? 'https' : 'http') + '://127.0.0.1:' + port;
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  expect: { timeout: 6000 },
  reporter: 'list',
  workers: 2,
  use: {
    baseURL,
    ignoreHTTPSErrors: localTLS,
    ...(process.env.PW_CHANNEL === 'chromium'
      ? {}
      : { channel: process.env.PW_CHANNEL || 'chrome' }),
    viewport: { width: 1366, height: 900 },
    serviceWorkers: 'block',
  },
  webServer: {
    command: localTLS
      ? 'node scripts/local.mjs'
      : 'wrangler dev --local --port ' + port + ' --inspector-port ' + (port + 150),
    url: baseURL,
    ignoreHTTPSErrors: localTLS,
    timeout: 30000,
    reuseExistingServer: false,
    env: { WRANGLER_SEND_METRICS: 'false', FRESH_PORT: String(port) },
  },
});
