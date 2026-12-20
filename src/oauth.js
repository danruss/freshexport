// FreshBooks authorization-code flow. No token or client secret goes into a
// URL, browser storage, error message or request to the site hosting the app.
// https://www.freshbooks.com/api/authentication
const API = 'https://api.freshbooks.com';
const CALLBACK = 'https://freshexport.escvt.com/callback/';
const AUTHORIZE = 'https://auth.freshbooks.com/oauth/authorize';
const WINDOW_MS = 10 * 60_000;
const READ_PATHS = [
  /^\/auth\/api\/v1\/users\/me$/,
  /^\/accounting\/account\/[A-Za-z0-9_-]+\/[a-z_]+\/[a-z_]+$/,
  /^\/projects\/business\/[A-Za-z0-9_-]+\/projects$/,
  /^\/timetracking\/business\/[A-Za-z0-9_-]+\/time_entries$/,
  /^\/comments\/business\/[A-Za-z0-9_-]+\/services$/,
];

class FreshBooksError extends Error {}

function failure(message, status = 400, retryAfterMs = null) {
  return Object.assign(new FreshBooksError(message), { status, retryAfterMs });
}

function apiUrl(path) {
  // No URL inputs, dot segments, backslashes, fragments or path encodings.
  if (
    typeof path !== 'string' ||
    /[\s\\#]/.test(path) ||
    !READ_PATHS.some((pattern) => pattern.test(path.split('?', 1)[0]))
  ) {
    throw failure('This request is outside the supported FreshBooks export paths.');
  }
  return API + path;
}

function redirectBase(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw failure('Check the FreshBooks redirect URI.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    (globalThis.location && url.origin !== globalThis.location.origin) ||
    value !== url.origin + url.pathname
  ) {
    throw failure('Use the exact redirect URI shown on this page.');
  }
  return value;
}

function retryDelay(header) {
  if (!header) return null;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

function httpError(response, tokenRequest) {
  const { status } = response;
  const delay = retryDelay(response.headers.get('Retry-After'));
  // Never forward FreshBooks response bodies, request URLs or raw exceptions.
  let message = 'FreshBooks could not complete this request. Try again.';
  if (status === 429) message = 'FreshBooks is limiting requests. Wait a moment and try again.';
  else if (tokenRequest && status < 500) {
    message =
      'FreshBooks could not authorize this app. Check your Client ID, Client Secret and redirect URI, then reconnect.';
  } else if (status === 401) message = 'FreshBooks access expired. Please reconnect.';
  else if (status === 403)
    message = 'FreshBooks denied access. Check the Read scopes and business permissions.';
  else if (status === 404) message = 'This resource is unavailable for this FreshBooks business.';
  return failure(message, status, delay);
}

function checkSignal(signal) {
  if (signal?.aborted) throw new DOMException('Request cancelled.', 'AbortError');
}

export function createOAuthSession({
  clientId,
  clientSecret,
  redirectUri = CALLBACK,
  scopes,
  fetchImpl = globalThis.fetch,
}) {
  clientId = typeof clientId === 'string' ? clientId.trim() : '';
  clientSecret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
  if (!clientId || !clientSecret || /\s/.test(clientId + clientSecret)) {
    throw failure('Copy the Client ID and Client Secret from your FreshBooks app.');
  }
  if (
    !Array.isArray(scopes) ||
    !scopes.length ||
    !scopes.every((scope) => typeof scope === 'string' && /^user:[a-z0-9_]+:read$/.test(scope))
  ) {
    throw failure('FreshExport requires read-only FreshBooks scopes.');
  }
  redirectBase(redirectUri);
  const lifetime = new AbortController();
  const deadline = Date.now() + WINDOW_MS;
  const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: [...new Set(scopes)].join(' '),
    state,
  });
  const authorizeUrl = AUTHORIZE + '?' + query.toString().replaceAll('+', '%20');
  let consumed = false;
  let tokens;
  let refreshing;

  function clear() {
    consumed = true;
    tokens = undefined;
    clientSecret = '';
    clientId = '';
    lifetime.abort();
  }

  async function send(url, options, signal) {
    checkSignal(lifetime.signal);
    checkSignal(signal);
    const pending = new AbortController();
    const abort = () => pending.abort();
    lifetime.signal.addEventListener('abort', abort, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, 60_000);
    try {
      const response = await fetchImpl(url, {
        mode: 'cors',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        ...options,
        signal: pending.signal,
      });
      if (!response.ok) throw httpError(response, options.method === 'POST');
      const result = await response.json();
      checkSignal(pending.signal);
      return result;
    } catch (error) {
      checkSignal(lifetime.signal);
      checkSignal(signal);
      if (pending.signal.aborted) throw failure('FreshBooks timed out. Try again.', 0);
      if (error instanceof FreshBooksError) throw error;
      throw failure(
        'Could not read a response from FreshBooks. Check your connection and try again.',
        0,
      );
    } finally {
      clearTimeout(timeout);
      lifetime.signal.removeEventListener('abort', abort);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function exchange(grant, signal) {
    const result = await send(
      API + '/auth/oauth/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ...grant,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }),
      },
      signal,
    );
    checkSignal(lifetime.signal);
    checkSignal(signal);
    if (
      typeof result?.access_token !== 'string' ||
      !/^[\x21-\x7e]+$/.test(result.access_token) ||
      (result.token_type && String(result.token_type).toLowerCase() !== 'bearer')
    ) {
      throw failure('FreshBooks did not return a usable access token. Please reconnect.', 401);
    }
    // Allowlist the granted scopes by shape. FreshBooks may grant the app's whole
    // enabled set, so this does not require a subset of the requested scopes.
    if (result.scope !== undefined && result.scope !== null && result.scope !== '') {
      const granted =
        typeof result.scope === 'string' ? result.scope.split(/[\s,]+/).filter(Boolean) : [];
      if (!granted.length || !granted.every((scope) => /^user:[a-z0-9_]+:read$/.test(scope))) {
        throw failure(
          'FreshBooks returned unsupported permissions. Enable only the listed Read scopes, leave MCP and Write off, and reconnect.',
          403,
        );
      }
    }
    const duration = Number(result.expires_in) * 1000;
    tokens = {
      access: result.access_token,
      refresh: typeof result.refresh_token === 'string' ? result.refresh_token : '',
      refreshAt: duration > 0 ? Date.now() + duration - Math.min(duration / 10, 30_000) : Infinity,
    };
    if (!tokens.refresh) clientSecret = '';
  }

  async function acceptCallback(value, { signal } = {}) {
    if (consumed) throw failure('This connection link has already been used. Start again.');
    if (Date.now() >= deadline) {
      clear();
      throw failure('The connection link expired. Start again.');
    }
    checkSignal(signal);
    const invalid = () =>
      failure('This callback does not match your connection. Use the latest FreshBooks link.');
    const href = value instanceof URL ? value.href : value;
    if (
      typeof href !== 'string' ||
      !href.startsWith(redirectUri + '?') ||
      href.includes('#') ||
      /[\r\n\t]/.test(href)
    )
      throw invalid();
    const params = new URL(href).searchParams;
    if (params.getAll('state').length !== 1 || params.get('state') !== state) throw invalid();
    // Mark used before awaiting anything so replayed messages cannot exchange twice.
    consumed = true;
    try {
      if (params.has('error')) {
        if (params.get('error') === 'invalid_scope') {
          throw failure(
            'FreshBooks rejected the scopes. Enable the listed Read scopes, save your app, and reconnect.',
          );
        }
        throw failure(
          'FreshBooks authorization was declined. Please reconnect if you want to continue.',
        );
      }
      const code = params.get('code');
      if (params.getAll('code').length !== 1 || !code || /\s/.test(code)) throw invalid();
      await exchange({ grant_type: 'authorization_code', code }, signal);
    } catch (error) {
      clear();
      throw error;
    }
  }

  function refresh(snapshot) {
    if (!snapshot.refresh) throw failure('FreshBooks access expired. Please reconnect.', 401);
    if (tokens !== snapshot) return;
    // A FreshBooks refresh token can only be exchanged once. Share its result, and never
    // tie it to one caller's signal: cancelling an export must not strand the rotated
    // token or end the session for other callers. clear() and the timeout still stop it.
    refreshing ??= exchange({ grant_type: 'refresh_token', refresh_token: snapshot.refresh })
      .catch((error) => {
        clear();
        // The session is gone whatever the cause. Report it as expired access so
        // callers return to the connection step instead of retrying a dead session.
        if (error instanceof FreshBooksError) error.status = 401;
        throw error;
      })
      .finally(() => {
        refreshing = undefined;
      });
    return refreshing;
  }

  async function request(path, { signal } = {}) {
    const url = apiUrl(path);
    if (!tokens) throw failure('Connect to FreshBooks first.', 401);
    checkSignal(signal);
    if (tokens.refresh && Date.now() >= tokens.refreshAt) {
      await refresh(tokens);
      checkSignal(signal);
    }
    const read = () => {
      checkSignal(lifetime.signal);
      return send(
        url,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: 'Bearer ' + tokens.access },
        },
        signal,
      );
    };
    const snapshot = tokens;
    try {
      return await read();
    } catch (error) {
      if (error.status !== 401 || !snapshot?.refresh) throw error;
      await refresh(snapshot);
      checkSignal(signal);
      return read();
    }
  }

  return Object.freeze({ authorizeUrl, state, acceptCallback, request, clear });
}
