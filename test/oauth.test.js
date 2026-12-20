import test from 'node:test';
import assert from 'node:assert/strict';
import { createOAuthSession } from '../src/oauth.js';
import { RESOURCES, SCOPES, listBusinesses, exportRecords } from '../src/freshbooks.js';

const callback = 'https://freshexport.escvt.com/callback/';
const base = 'https://api.freshbooks.com';
const me = '/auth/api/v1/users/me';
const config = {
  clientId: 'example-client',
  clientSecret: 'example-secret',
  scopes: ['user:profile:read', 'user:invoices:read'],
};
const token = {
  access_token: 'example.bearer',
  refresh_token: 'example.refresh',
  token_type: 'Bearer',
  expires_in: 3600,
  scope: 'user:profile:read user:invoices:read',
};
const json = (body, status = 200, headers) => Response.json(body, { status, headers });
const callbackFor = (session, query = 'code=temporary') =>
  callback + '?state=' + session.state + '&' + query;

function fixture(steps = [], overrides = {}) {
  const calls = [];
  const session = createOAuthSession({
    ...config,
    ...overrides,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      const next = steps.shift();
      if (!next) throw new Error('Unexpected request');
      return typeof next === 'function' ? next(options) : next;
    },
  });
  return {
    session,
    calls,
    connect: (opts) => session.acceptCallback(callbackFor(session), opts),
  };
}

test('authorization requests only unique read scopes with a fresh state, never the secret', () => {
  const { session, calls } = fixture([], { scopes: [...config.scopes, config.scopes[0]] });
  const url = new URL(session.authorizeUrl);
  assert.equal(url.origin + url.pathname, 'https://auth.freshbooks.com/oauth/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), config.clientId);
  assert.equal(url.searchParams.get('redirect_uri'), callback);
  assert.equal(url.searchParams.get('scope'), config.scopes.join(' '));
  assert.ok(session.authorizeUrl.includes('%20'));
  assert.equal(url.searchParams.get('state'), session.state);
  assert.match(session.state, /^[a-f0-9]{64}$/);
  assert.notEqual(session.state, fixture().session.state);
  assert.ok(!JSON.stringify(session).includes(config.clientSecret));
  assert.equal(calls.length, 0);
});

test('rejects unsafe input before sending requests', () => {
  for (const overrides of [
    { clientSecret: ' ' },
    { clientId: '' },
    { scopes: [] },
    { scopes: ['mcp:all:read'] },
    { scopes: ['user:invoices:write'] },
    { scopes: ['user:clients:read user:invoices:write'] },
    { redirectUri: 'http://example.com/callback' },
    { redirectUri: 'https://user:pass@example.com/callback' },
    { redirectUri: callback + '?param=123' },
    { redirectUri: callback + '#fragment' },
  ])
    assert.throws(() => fixture([], overrides), { status: 400 });
});

test('only exact callbacks with one matching state are accepted', async () => {
  const { session, calls, connect } = fixture([json(token)]);
  for (const value of [
    'not a URL',
    callback + '?code=abc',
    callback + '?state=invalid&code=abc',
    callbackFor(session) + '&state=' + session.state,
    callbackFor(session).replace('https://', 'http://'),
    callbackFor(session).replace('/callback/', '/callback'),
    callbackFor(session).replace('escvt.com', 'escvt.com.example.com'),
    callbackFor(session).replace('https://', 'https://someone@'),
    callbackFor(session) + '#fragment',
  ])
    await assert.rejects(session.acceptCallback(value), { status: 400 });
  assert.equal(calls.length, 0);
  await connect();
  assert.equal(calls.length, 1);
});

test('expired callbacks cannot be redeemed', async (t) => {
  const now = Date.now();
  const { connect, calls } = fixture();
  t.mock.method(Date, 'now', () => now + 11 * 60_000);
  await assert.rejects(connect(), /expired/);
  assert.equal(calls.length, 0);
});

test('denied and malformed callbacks stay local, expose no untrusted error text and are consumed', async () => {
  for (const query of [
    'code=',
    'code=x&code=y',
    'error=access_denied&error_description=UNSAFE',
    'code=y&error=invalid_scope&error_description=UNSAFE',
  ]) {
    const { session, calls, connect } = fixture();
    await assert.rejects(
      session.acceptCallback(callbackFor(session, query)),
      (err) =>
        !err.message.includes('UNSAFE') &&
        (query.includes('invalid_scope') ? /Read/.test(err.message) : true),
    );
    await assert.rejects(connect(), /used/);
    assert.equal(calls.length, 0);
  }
});

test('exchanges code once, requests exact endpoints, never persists or returns tokens', async () => {
  const paths = [
    me,
    '/accounting/account/a_23-4/invoices/invoices?include%5B%5D=lines&page=1&per_page=100',
    '/projects/business/23/projects',
    '/timetracking/business/23/time_entries',
    '/comments/business/23/services',
  ];
  const { session, calls, connect } = fixture([
    json(token),
    ...paths.map(() => json({ ok: true })),
  ]);
  await assert.rejects(session.request(me), { status: 401 });
  const connected = connect();
  await assert.rejects(connect(), /used/);
  assert.equal(await connected, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, base + '/auth/oauth/token');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].body), {
    grant_type: 'authorization_code',
    code: 'temporary',
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: callback,
  });
  for (const path of paths) {
    assert.deepEqual(await session.request(path), { ok: true });
    const call = calls.at(-1);
    assert.equal(call.url, base + path);
    assert.equal(call.method, 'GET');
    assert.equal(call.body, undefined);
    assert.deepEqual(call.headers, {
      Accept: 'application/json',
      Authorization: 'Bearer ' + token.access_token,
    });
  }
  for (const call of calls) {
    assert.equal(call.redirect, 'error');
    assert.equal(call.credentials, 'omit');
    assert.equal(call.mode, 'cors');
    assert.equal(call.cache, 'no-store');
    assert.equal(call.referrerPolicy, 'no-referrer');
  }
  assert.doesNotMatch(JSON.stringify(session), /example\.(bearer|refresh)/);
});

test('allows a custom same-origin loopback redirect for local tests', async () => {
  const redirectUri = 'http://127.0.0.1:8788/callback/';
  const { session, calls } = fixture([json(token)], { redirectUri });
  await session.acceptCallback(new URL(callbackFor(session).replace(callback, redirectUri)));
  assert.equal(JSON.parse(calls[0].body).redirect_uri, redirectUri);
});

test('all selectable FreshBooks resources fit the read-only URL and scope allowlist', async () => {
  const paths = [];
  const session = createOAuthSession({
    ...config,
    scopes: SCOPES,
    fetchImpl: async (href, options) => {
      const { pathname } = new URL(href);
      if (options.method === 'POST') return json(token);
      paths.push(pathname);
      if (pathname === me)
        return json({
          response: {
            business_memberships: [{ business: { id: 7, account_id: 'EXAMPLE' } }],
          },
        });
      return json({ [pathname.split('/').at(-1)]: [], page: 1, pages: 1, total: 0 });
    },
  });
  await session.acceptCallback(callbackFor(session));
  const [business] = await listBusinesses(session.request);
  const ids = RESOURCES.map((resource) => resource.id);
  const data = await exportRecords(session.request, business, ids);
  assert.deepEqual(Object.keys(data), ids);
  assert.equal(new Set(paths).size, ids.length + 1);
});

test('absolute, malformed, traversal, token, and unrelated paths never receive bearer tokens', async () => {
  const { session, calls, connect } = fixture([json(token)]);
  await connect();
  for (const path of [
    'https://example.com/',
    '//example.com/path',
    base + me,
    '/auth/oauth/token',
    '/auth/oauth/revoke',
    '/not-allowed',
    '/accounting/account/../../test',
    '/accounting/account/%2e%2e/invoices/invoices',
    '/projects/business/14/projects#x',
    '/accounting/account/test/clients/clients\\example',
    me + '\r\n',
    null,
  ])
    await assert.rejects(session.request(path), { status: 400 });
  assert.equal(calls.length, 1);
});

test('invalid token responses and write permissions end the connection', async () => {
  for (const payload of [
    {},
    { access_token: 'bad\r\nvalue' },
    { ...token, token_type: 'unknown' },
    { ...token, scope: 'user:invoices:read user:clients:write' },
    { ...token, scope: 'admin:all:legacy' },
    { ...token, scope: 'user:profile:read mcp:all:read' },
    { ...token, scope: 'user:profile:read admin:all' },
    { ...token, scope: 'user:billable_items:writeonly' },
    { ...token, scope: ['user:profile:read'] },
    { ...token, scope: ' , ' },
  ]) {
    const { session, calls, connect } = fixture([json(payload)]);
    await assert.rejects(connect());
    await assert.rejects(session.request(me), { status: 401 });
    assert.equal(calls.length, 1);
  }
});

test('HTTP, network and parsing errors are redacted and report status and optional retry delays', async () => {
  const { session, connect } = fixture([
    json(token),
    json({ error: 'UNSAFE' }, 429, { 'Retry-After': '7' }),
    json({ error: 'UNSAFE' }, 403),
    new Response('UNSAFE'),
    () => {
      throw new Error('UNSAFE');
    },
  ]);
  await connect();
  for (const [status, retryAfterMs] of [
    [429, 7000],
    [403, null],
    [0, null],
    [0, null],
  ]) {
    await assert.rejects(
      session.request(me),
      (e) =>
        e.status === status && e.retryAfterMs === retryAfterMs && !e.message.includes('UNSAFE'),
    );
  }
});

test('an expired token refreshes once, rotates refresh tokens and never loops on repeated 401', async () => {
  const { session, calls, connect } = fixture([
    json(token),
    json({}, 401),
    json({ ...token, access_token: 'second', refresh_token: 'next' }),
    json({ ok: true }),
    json({}, 401),
    json({ ...token, access_token: 'third' }),
    json({}, 401),
  ]);
  await connect();
  assert.deepEqual(await session.request(me), { ok: true });
  assert.equal(JSON.parse(calls[2].body).refresh_token, token.refresh_token);
  assert.equal(calls[3].headers.Authorization, 'Bearer second');
  await assert.rejects(session.request(me), { status: 401 });
  assert.equal(calls.length, 7);
  assert.equal(JSON.parse(calls[5].body).refresh_token, 'next');
  assert.equal(calls[6].headers.Authorization, 'Bearer third');
});

test('concurrent reads share one proactive refresh when the token nears expiry', async (t) => {
  const { session, calls, connect } = fixture([
    json(token),
    json({ ...token, access_token: 'new' }),
    json({ n: 1 }),
    json({ n: 2 }),
  ]);
  await connect();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 3580_000);
  assert.deepEqual(await Promise.all([session.request(me), session.request(me)]), [
    { n: 1 },
    { n: 2 },
  ]);
  assert.equal(calls.length, 4);
  assert.equal(JSON.parse(calls[1].body).grant_type, 'refresh_token');
  assert.equal(calls[2].headers.Authorization, 'Bearer new');
  assert.equal(calls[3].headers.Authorization, 'Bearer new');
});

test('failed refresh invalidates the local session and redacts the error', async () => {
  const { session, calls, connect } = fixture([
    json(token),
    json({}, 401),
    json({ error: 'UNSAFE' }, 400),
  ]);
  await connect();
  await assert.rejects(
    session.request(me),
    // The session is gone, so callers see expired access and return to the connection step.
    (err) => err.status === 401 && !err.message.includes('UNSAFE'),
  );
  await assert.rejects(session.request(me), { status: 401 });
  assert.equal(calls.length, 3);
});

test('cancelling a read aborts only that request and does not leak cancellation details', async () => {
  const { session, calls, connect } = fixture([json(token), json({}), json({ ok: true })]);
  await connect();
  const controller = new AbortController();
  const pending = session.request(me, { signal: controller.signal });
  controller.abort('UNSAFE');
  assert.equal(calls[1].signal.aborted, true);
  await assert.rejects(pending, { name: 'AbortError', message: 'Request cancelled.' });
  await assert.rejects(session.request(me, { signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(await session.request(me), { ok: true });
  assert.equal(calls.length, 3);
});

test('clear cancels in-flight exchanges and prevents late completion from restoring access', async () => {
  const { session, calls, connect } = fixture([json(token)]);
  const pending = connect();
  session.clear();
  assert.equal(calls[0].signal.aborted, true);
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(session.request(me), { status: 401 });
  await assert.rejects(connect(), /used/);
  assert.equal(calls.length, 1);
});

test('granted scopes are allowlisted by shape, and a missing scope field is tolerated', async () => {
  for (const scope of [
    undefined,
    'user:profile:read',
    'user:profile:read,user:bills:read\tuser:clients:read',
  ]) {
    const { session, connect } = fixture([json({ ...token, scope }), json({ ok: true })]);
    await connect();
    assert.deepEqual(await session.request(me), { ok: true });
  }
});

test('cancelling one caller during a shared refresh keeps the session and the rotated token', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const { session, calls, connect } = fixture([
    json(token),
    async () => {
      await held;
      return json({ ...token, access_token: 'second', refresh_token: 'next' });
    },
    json({ ok: 1 }),
    json({ ok: 2 }),
  ]);
  await connect();
  t.mock.timers.tick(3600_000);
  const controller = new AbortController();
  const cancelled = session.request(me, { signal: controller.signal });
  const other = session.request(me);
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  release();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.deepEqual(await other, { ok: 1 });
  assert.deepEqual(await session.request(me), { ok: 2 });
  assert.equal(calls.filter((call) => call.method === 'POST').length, 2);
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer second');
});

test('a refresh that grants wider access ends the session as expired access', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const { session, connect } = fixture([json(token), json({ ...token, scope: 'admin:all' })]);
  await connect();
  t.mock.timers.tick(3600_000);
  await assert.rejects(session.request(me), { status: 401 });
  await assert.rejects(session.request(me), { status: 401 });
});
