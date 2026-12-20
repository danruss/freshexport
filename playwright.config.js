import { defineConfig } from '@playwright/test';
const port = Number(process.env.FRESH_PORT || 49184);
const baseURL = 'http://127.0.0.1:' + port;
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  expect: { timeout: 6000 },
  reporter: 'list',
  workers: 2,
  use: {
    baseURL,
    ...(process.env.PW_CHANNEL === 'chromium'
      ? {}
      : { channel: process.env.PW_CHANNEL || 'chrome' }),
    viewport: { width: 1366, height: 900 },
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'wrangler dev --local --port ' + port + ' --inspector-port ' + (port + 150),
    url: baseURL,
    timeout: 30000,
    reuseExistingServer: false,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
