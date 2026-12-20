import { test, expect } from '@playwright/test';

// Every credential, account and response in this suite is fictitious. Intercept
// the entire context before navigation so even the popup's first request is local.
const clientId = 'test-client-id';
const secret = 'test-client-secret';
const token = 'mock-bearer-value';
const code = 'mock-one-time-code';
const profile = '/auth/api/v1/users/me';
const clients = '/accounting/account/selected-account/users/clients';
const authOrigin = 'https://auth.freshbooks.com';
const apiOrigin = 'https://api.freshbooks.com';
const records = [
  { id: 1, organization: 'Sample-Company-Alpha' },
  { id: 2, organization: 'Sample-Company-Beta' },
];

test.use({ serviceWorkers: 'block' });

async function start(page, baseURL, { rejectSecondPage = false } = {}) {
  const context = page.context();
  const origin = new URL(baseURL || 'http://127.0.0.1:49184').origin;
  expect(origin).toMatch(/^https?:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
  const callback = origin + '/callback/';
  const local = [];
  const exchanges = [];
  const reads = [];
  const unexpected = [];
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.routeWebSocket('**/*', (socket) => socket.close());
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin && req.method() === 'GET') {
      local.push({ url: req.url(), headers: req.headers() });
      return route.continue();
    }
    if (
      url.origin === authOrigin &&
      url.pathname === '/oauth/authorize' &&
      req.method() === 'GET'
    ) {
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Mock consent</title>',
      });
    }
    if (url.origin === apiOrigin) {
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname === '/auth/oauth/token' && !url.search && req.method() === 'POST') {
        exchanges.push(req.postDataJSON());
        return route.fulfill({
          headers,
          json: {
            access_token: token,
            refresh_token: 'mock-refresh-value',
            expires_in: 3600,
            scope: 'user:profile:read user:account:read user:clients:read',
          },
        });
      }
      if (req.method() === 'GET' && req.headers().authorization === 'Bearer ' + token) {
        reads.push(url);
        if (url.pathname === profile)
          return route.fulfill({
            headers,
            json: {
              response: {
                business_memberships: [
                  { business: { id: 11, account_id: 'other-account', name: 'Example North' } },
                  { business: { id: 12, account_id: 'selected-account', name: 'Example South' } },
                ],
              },
            },
          });
        if (url.pathname === clients) {
          const current = Number(url.searchParams.get('page'));
          if (current === 2 && rejectSecondPage) {
            rejectSecondPage = false;
            return route.fulfill({ headers, status: 403, json: { error: 'UNTRUSTED-DIAGNOSTIC' } });
          }
          const result = {
            page: current,
            per_page: 1,
            pages: 2,
            total: 2,
            clients: [records[current - 1]],
          };
          return route.fulfill({ headers, json: { response: { result } } });
        }
      }
    }
    unexpected.push(req.method() + ' ' + url.origin + url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  await expect(page.locator('#uri')).toHaveValue(callback);
  await page.locator('#continue').click();

  async function verifyPrivacy() {
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
    // The initial callback GET necessarily carries the temporary code and state.
    // No request to the static host should contain a secret, token or source data.
    const transmitted = JSON.stringify(local);
    for (const value of [
      secret,
      token,
      'mock-refresh-value',
      ...records.map((row) => row.organization),
    ]) {
      expect(transmitted).not.toContain(value);
    }
    for (const request of local) {
      expect(request.headers.referer).toBeUndefined();
      if (new URL(request.url).pathname !== '/callback/') expect(request.url).not.toContain(code);
    }
    expect(
      await page.evaluate(async () => ({
        local: localStorage.length,
        session: sessionStorage.length,
        cookies: document.cookie,
        databases: await indexedDB.databases(),
        caches: await caches.keys(),
      })),
    ).toEqual({ local: 0, session: 0, cookies: '', databases: [], caches: [] });
  }
  return { callback, exchanges, reads, verifyPrivacy };
}

async function enterCredentials(page) {
  await page.locator('#client').fill(clientId);
  await expect(page.locator('#secret')).toHaveAttribute('type', 'password');
  await page.locator('#secret').fill(secret);
}

async function authorize(page, callback) {
  await enterCredentials(page);
  const opened = page.context().waitForEvent('page');
  await page.locator('#authorize').click();
  const popup = await opened;
  await popup.waitForURL(/^https:\/\/auth\.freshbooks\.com\/oauth\/authorize\?/);
  expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  const url = new URL(popup.url());
  expect(url.href).not.toContain(secret);
  expect(url.searchParams.get('redirect_uri')).toBe(callback);
  expect(url.searchParams.get('client_id')).toBe(clientId);
  expect(url.searchParams.get('response_type')).toBe('code');
  const state = url.searchParams.get('state');
  expect(state).toMatch(/^[a-f0-9]{64}$/);
  const scopes = url.searchParams.get('scope').split(' ');
  expect(scopes.every((scope) => /^user:[a-z_]+:read$/.test(scope))).toBeTruthy();
  const respond = async (params = { code }) => {
    const target = callback + '?' + new URLSearchParams({ state, ...params });
    await popup.goto(target, { waitUntil: 'commit' });
  };
  return { popup, state, scopes, respond };
}

test('limited permission, business choice, two-page export, local download and session cleanup', async ({
  page,
  baseURL,
}) => {
  const { callback, exchanges, reads, verifyPrivacy } = await start(page, baseURL);
  await page.locator('.access summary').click();
  await page.locator('#basic').click();
  await page.locator('input[name=access][value=invoices]').uncheck();
  const consent = await authorize(page, callback);
  expect(consent.scopes).toEqual(['user:profile:read', 'user:account:read', 'user:clients:read']);
  await consent.respond();
  await expect(page.locator('#business')).toBeVisible();
  await expect.poll(() => consent.popup.isClosed()).toBe(true);
  expect(exchanges).toEqual([
    {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: secret,
      code,
      redirect_uri: callback,
    },
  ]);
  expect(reads.map((url) => url.pathname)).toEqual([profile]);
  await expect(page.locator('#prepare')).toBeDisabled();
  await expect(page.locator('input[name=include]')).toHaveCount(1);
  await page.locator('#business').selectOption('1');
  await page.locator('#prepare').click();
  await expect(page.locator('#download')).toBeVisible();
  expect(reads.map((url) => url.pathname)).toEqual([profile, clients, clients]);
  expect(reads.slice(1).map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
  const ready = page.waitForEvent('download');
  await page.locator('#download').click();
  const download = await ready;
  expect(download.suggestedFilename()).toMatch(/-clients\.csv$/);
  const bytes = [];
  for await (const chunk of await download.createReadStream()) bytes.push(chunk);
  const text = Buffer.concat(bytes).toString('utf8');
  expect(text).toBe('\uFEFFid,organization\r\n1,Sample-Company-Alpha\r\n2,Sample-Company-Beta\r\n');
  for (const value of [secret, token, code]) expect(text).not.toContain(value);
  await verifyPrivacy();
  await page.locator('#clear').click();
  await expect(page.locator('#download')).toHaveCount(0);
  await page.locator('#continue').click();
  await expect(page.locator('#secret')).toHaveValue('');
  await expect(page.locator('#client')).toHaveValue('');
  await verifyPrivacy();
});

test('blocked sign-in clears the credentials and explains how to retry', async ({
  page,
  baseURL,
}) => {
  const { exchanges, reads, verifyPrivacy } = await start(page, baseURL);
  await page.evaluate(() => {
    window.open = () => null;
  });
  await enterCredentials(page);
  await page.locator('#authorize').click();
  await expect(page.locator('#error')).toContainText(/pop-ups/i);
  await expect(page.locator('#secret')).toHaveValue('');
  expect(exchanges).toEqual([]);
  expect(reads).toEqual([]);
  await verifyPrivacy();
});

test('a browser without BroadcastChannel cannot collect credentials or start a broken sign-in', async ({
  page,
  baseURL,
}) => {
  await page.context().addInitScript(() => {
    window.BroadcastChannel = undefined;
  });
  const { exchanges, reads, verifyPrivacy } = await start(page, baseURL);
  await expect(page.locator('#error')).toContainText(/This browser can.t connect securely/);
  await expect(page.locator('#client, #secret, #authorize')).toHaveCount(0);
  expect(exchanges).toHaveLength(0);
  expect(reads).toHaveLength(0);
  await verifyPrivacy();
});

test('scope rejection is redacted and retry uses fresh state', async ({ page, baseURL }) => {
  const { callback, exchanges, verifyPrivacy } = await start(page, baseURL);
  const first = await authorize(page, callback);
  await first.respond({ error: 'invalid_scope', error_description: 'UNTRUSTED-DIAGNOSTIC' });
  await expect(page.locator('#error')).toContainText(/listed Read scopes/);
  await expect(page.locator('body')).not.toContainText('UNTRUSTED-DIAGNOSTIC');
  await expect(page.locator('#secret')).toHaveValue('');
  expect(exchanges).toHaveLength(0);
  const retry = await authorize(page, callback);
  expect(retry.state).not.toBe(first.state);
  await retry.respond();
  await expect(page.locator('#business')).toBeVisible();
  expect(exchanges).toHaveLength(1);
  await verifyPrivacy();
});

test('an unrelated callback clears its query string and cannot complete the waiting connection', async ({
  page,
  baseURL,
}) => {
  const { callback, exchanges, reads, verifyPrivacy } = await start(page, baseURL);
  const { popup, respond } = await authorize(page, callback);
  await respond({ state: 'f'.repeat(64), code: 'wrong-state' });
  await expect(popup).toHaveURL(callback);
  await expect(page.locator('#cancel')).toBeVisible();
  await page.locator('#cancel').click();
  await expect(page.locator('#authorize')).toBeVisible();
  expect(exchanges).toHaveLength(0);
  expect(reads).toHaveLength(0);
  await verifyPrivacy();
});

test('a denied second page never produces a partial file and retry starts on page one', async ({
  page,
  baseURL,
}) => {
  const { callback, reads, verifyPrivacy } = await start(page, baseURL, { rejectSecondPage: true });
  await page.locator('.access summary').click();
  await page.locator('#basic').click();
  await page.locator('input[name=access][value=invoices]').uncheck();
  const consent = await authorize(page, callback);
  await consent.respond();
  await page.locator('#business').selectOption('1');
  await page.locator('#prepare').click();
  await expect(page.locator('#error')).toContainText('No partial file');
  await expect(page.locator('body')).not.toContainText('UNTRUSTED-DIAGNOSTIC');
  await expect(page.locator('#download')).toHaveCount(0);
  await page.locator('#prepare').click();
  await expect(page.locator('#download')).toBeVisible();
  expect(reads.slice(1).map((url) => url.searchParams.get('page'))).toEqual(['1', '2', '1', '2']);
  await page.locator('#finish').click();
  await expect(page.locator('#continue')).toBeVisible();
  await verifyPrivacy();
});
