import { createOAuthSession } from './oauth.js';
import { RESOURCES, scopesFor, SCOPES, listBusinesses, exportRecords } from './freshbooks.js';
import { buildExport } from './formats.js';
import { makeZip } from './archive.js';
import { SAMPLE } from './sample.js';
import { icon } from './icons.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const view = $('#view');
const wizard = $('#wizard');
const redirectUri = location.origin + '/callback/';
const all = RESOURCES.map(({ id }) => id);
const initial = ['clients', 'invoices', 'payments', 'expenses'];
const preset = {
  csv: ['CSV', 'Spreadsheet tables', 'table'],
  json: ['JSON', 'Nested records', 'code'],
  xero: ['Xero', 'Contacts & invoices', 'file'],
  qbo: ['QuickBooks', 'Online · US', 'file'],
};
const html = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const selected = (name) => $$('input[name="' + name + '"]:checked').map((input) => input.value);
const set = (element, content) => {
  element.innerHTML = content;
};
const on = (selector, handler) => $(selector).addEventListener('click', handler);
const count = (n) => n.toLocaleString('en-US');

let allowed = [...all];
let choices = [...initial];
let format = 'csv';
let dateFormat = 'MM/DD/YYYY';
let demo = false;
let accounts = [];
let businessIndex = 0;
let session;
let operation;
let pending;
let disposeDownload;
let lastStep;

for (const holder of $$('[data-icon]')) holder.outerHTML = icon(holder.dataset.icon);
if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
  $('#local-question').textContent = 'You’re running a local copy of FreshExport.';
  $('[data-modal="local"] span').textContent = 'Local setup guide';
}

async function copySetup(event) {
  const button = event.currentTarget;
  const block = $('#local-commands');
  try {
    await navigator.clipboard.writeText(block.textContent);
    button.textContent = 'Copied';
    setTimeout(() => {
      button.textContent = 'Copy commands';
    }, 2000);
  } catch {
    if (!block.isConnected) return;
    window.getSelection()?.selectAllChildren(block);
    button.textContent = 'Selected · copy on your device';
  }
}

function showModal(id) {
  $('#dialog-title').textContent = {
    privacy: 'How your data stays private',
    help: 'How FreshExport works',
    local: 'Run FreshExport locally',
  }[id];
  $('#dialog-body').replaceChildren($('#' + id).content.cloneNode(true));
  if (id === 'local') on('#copy-local', copySetup);
  $('#details').showModal();
}
document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-modal]');
  if (trigger) showModal(trigger.dataset.modal);
  if (event.target === $('#details')) {
    const rect = event.target.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      event.target.close();
  }
});

function step(number, content, move = true) {
  disposeDownload?.();
  $$('.steps li').forEach((li, i) => {
    li.classList.toggle('done', i + 1 < number && !demo);
    li.classList.toggle('skipped', i + 1 < number && demo);
    if (i + 1 === number) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
    set(li.querySelector('span'), i + 1 < number && !demo ? icon('check') : String(i + 1));
  });
  set(view, content);
  const active = demo || Boolean(session);
  $('#try').hidden = active;
  $('#session').hidden = !active;
  if (active) {
    set(
      $('#session'),
      demo
        ? `<div class="spot lavender">${icon('flask')}</div><h2>Sample mode</h2><p>Explore fictional records from Maple Studio. No FreshBooks account is connected.</p><button class="link" id="clear">${icon('back')} Exit sample mode</button>`
        : `<div class="spot sky">${icon('lock')}</div><h2>Temporary session</h2><p>Clear the connection when you’re done. Revoke access in FreshBooks Integrations if you’re finished with the app.</p><button class="link" id="clear">Clear session ${icon('close')}</button>`,
    );
    on('#clear', () => reset());
  } else $('#session').replaceChildren();
  if (move) {
    const title = view.querySelector('h2');
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    if (
      wizard.getBoundingClientRect().top < 0 ||
      (lastStep !== number && innerWidth < 760) ||
      (number === 3 && innerHeight < 880)
    )
      wizard.scrollIntoView({ block: 'start' });
  }
  lastStep = number;
}
function errorMessage(text, target = $('#error')) {
  target.textContent = text;
  target.hidden = !text;
  if (text) target.scrollIntoView({ block: 'nearest' });
}

function scopeList(ids) {
  return scopesFor(ids)
    .map((s) => `<li><code>${html(s)}</code></li>`)
    .join('');
}
function recordChoices(name, list, values, fixed = []) {
  return RESOURCES.filter((r) => list.includes(r.id))
    .map(
      ({ id, label }) => `
    <label class="tick"><input type="checkbox" name="${html(name)}" value="${html(id)}" ${values.includes(id) ? 'checked' : ''} ${fixed.includes(id) ? 'disabled' : ''}>${html(label)}</label>`,
    )
    .join('');
}

function setup(move = false) {
  step(
    1,
    `<div class="inside setup">
      <h2>Create your FreshBooks app</h2>
      <p class="intro">Set up a read-only connection in your FreshBooks account.</p>
      <ol class="instructions">
        <li><div>Open <a target="_blank" rel="noopener noreferrer" href="https://my.freshbooks.com/#/developer/new">Create App in FreshBooks ${icon('external')}</a>. Give your app a unique name, like <strong>My Studio Export</strong>.</div></li>
        <li><div>Paste this into the <strong>Redirect URI</strong> field.
          <div class="copybox">
            <textarea rows="1" aria-label="Redirect URI" id="uri" readonly spellcheck="false">${html(redirectUri)}</textarea>
            <button id="copy" class="copy" aria-live="polite">${icon('copy')} Copy</button>
          </div>
          <small id="copy-hint" role="status"></small>
        </div></li>
        <li><div>Under <strong>Scopes</strong>, select <strong>only the listed Read scopes</strong>. Leave MCP and Write off, then save.
          <details id="scopes"><summary>View ${SCOPES.length} required scopes ${icon('down')}</summary>
            <p>These cover all ${all.length} record types. FreshBooks selects profile by default. For a smaller export, choose <strong>Limit read access</strong> in the next step to see a shorter list before saving your app.</p>
            <ul class="scope-list">${scopeList(all)}</ul>
          </details>
        </div></li>
        <li><div>Keep your <strong>Client ID</strong> and <strong>Client Secret</strong> handy for the next step.</div></li>
      </ol>
    </div>
    <div class="actions"><span class="muted">${icon('lock')} Read-only access</span><button id="continue" class="button">Continue ${icon('arrow')}</button></div>`,
    move,
  );
  on('#continue', () => connect());
  on('#uri', (event) => event.target.select());
  on('#copy', async (event) => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(redirectUri);
      set(button, icon('check') + ' Copied');
      setTimeout(() => set(button, icon('copy') + ' Copy'), 2000);
    } catch {
      if (button.isConnected) {
        $('#uri').select();
        $('#copy-hint').textContent = 'The address is selected. Use Copy on your device.';
      }
    }
  });
}

function connect(message = '') {
  if (typeof BroadcastChannel !== 'function') {
    step(
      2,
      '<div class="inside"><h2>Connect to FreshBooks</h2><p role="alert" id="error">This browser can’t connect securely. Open FreshExport in a current version of Chrome, Safari, Edge, or Firefox and allow communication between tabs.</p></div><div class="actions"><button class="back" id="prev">Back</button></div>',
    );
    on('#prev', () => setup(true));
    return;
  }
  step(
    2,
    `<form id="connect" autocomplete="off" method="post">
    <div class="inside">
      <h2>Connect to FreshBooks</h2>
      <p class="intro">Use the credentials from your dedicated <a href="https://my.freshbooks.com/#/developer" target="_blank" rel="noopener noreferrer">FreshBooks app ${icon('out')}</a>. Your password belongs only on FreshBooks.</p>
      <div id="error" role="alert" hidden></div>
      <label for="client" class="field-label">Client ID</label>
      <input class="field" id="client" required maxlength="512" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Paste your Client ID">
      <label for="secret" class="field-label">Client Secret</label>
      <div class="secret">
        <input class="field" id="secret" required maxlength="1024" type="password" spellcheck="false" autocapitalize="off" autocomplete="new-password" placeholder="Paste your Client Secret">
        <button class="icon-button" id="eye" type="button" aria-label="Show Client Secret">${icon('eye')}</button>
      </div>
      <div class="fine">${icon('lock')}<span>Sent directly to FreshBooks. We don’t store your credentials.</span></div>
      <details class="access">
        <summary>Limit read access <span id="access-count"></span> ${icon('down')}</summary>
        <p>Allow only the records you may want to export. FreshBooks requires all the listed scopes for this selection.</p>
        <div class="toggle-bar"><button type="button" class="link" id="whole">Select all</button><button type="button" class="link" id="basic">Clients &amp; invoices only</button></div>
        <div id="access" class="checks">${recordChoices('access', all, allowed)}</div>
        <ul id="needed" class="scope-list"></ul>
      </details>
    </div>
    <div class="actions"><button class="back" id="prev" type="button">${icon('back')} Back</button><button class="button" id="authorize">Connect FreshBooks ${icon('external')}</button></div>
  </form>`,
  );
  if (message) errorMessage(message);
  on('#prev', () => setup(true));
  on('#eye', (event) => {
    const el = $('#secret');
    const show = el.type === 'password';
    el.type = show ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-label', (show ? 'Hide' : 'Show') + ' Client Secret');
    set(event.currentTarget, icon(show ? 'hide' : 'eye'));
  });
  function sync() {
    allowed = selected('access');
    $('#access-count').textContent = '(' + allowed.length + ' of ' + all.length + ')';
    set($('#needed'), scopeList(allowed));
    $('#authorize').disabled = !allowed.length;
  }
  $('#access').addEventListener('change', sync);
  function limit(values) {
    for (const input of $$('[name=access]')) input.checked = values.includes(input.value);
    sync();
  }
  on('#basic', () => limit(['clients', 'invoices']));
  on('#whole', () => limit(all));
  sync();
  $('#connect').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!allowed.length) return;
    try {
      session = createOAuthSession({
        clientId: $('#client').value,
        clientSecret: $('#secret').value,
        redirectUri,
        scopes: scopesFor(allowed),
      });
    } catch (error) {
      return errorMessage(error.message);
    }
    $('#secret').value = $('#client').value = '';
    choices = initial.filter((id) => allowed.includes(id));
    if (!choices.length) choices = [...allowed];
    authorize();
  });
}

// The random channel keeps independent tabs separate. The OAuth client also
// enforces the exact callback URL, state, one-use rule and expiry.
function authorize() {
  const current = session;
  const controller = (operation = new AbortController());
  let popup;
  let channel;
  let timer;
  const cleanup = (close = false) => {
    clearTimeout(timer);
    channel?.close();

    if (close) {
      try {
        popup?.close();
      } catch {}
    }
    pending = undefined;
  };
  function fail(text) {
    if (current !== session) return;
    clear();
    connect(text);
  }
  async function accept(message) {
    if (
      !pending ||
      session !== current ||
      message?.type !== 'freshexport-callback' ||
      message.state !== current.state ||
      typeof message.callback !== 'string' ||
      !message.callback.startsWith(redirectUri + '?')
    )
      return;
    const ack = { type: 'freshexport-ack', state: current.state };
    channel?.postMessage(ack);

    cleanup();
    $('#auth-title').textContent = 'Reading your business list…';
    $('#auth-note').textContent = 'FreshBooks is confirming your access. Keep this tab open.';
    try {
      await current.acceptCallback(message.callback, { signal: controller.signal });
      const businesses = await listBusinesses(current.request, { signal: controller.signal });
      if (session !== current) return;
      if (!businesses.length)
        return fail('No businesses were found. Check your FreshBooks membership and reconnect.');
      accounts = businesses;
      businessIndex = accounts.length === 1 ? 0 : -1;
      operation = undefined;
      configure();
    } catch (error) {
      // Only messages written by this app: FreshBooks statuses or the business list.
      if (!controller.signal.aborted)
        fail(
          Number.isInteger(error?.status) || error?.resourceId
            ? error.message
            : 'Could not finish connecting to FreshBooks. Please reconnect.',
        );
    }
  }
  pending = cleanup;
  try {
    channel = new BroadcastChannel('freshexport-' + current.state);
    channel.onmessage = (event) => accept(event.data);
    popup = window.open('about:blank', '_blank');
    if (!popup)
      return fail(
        'Your browser blocked the sign-in tab. Allow pop-ups for this site and connect again.',
      );
    popup.opener = null;
    popup.location.replace(current.authorizeUrl);
  } catch {
    return fail('Could not open FreshBooks. Allow pop-ups for this site and reconnect.');
  }
  timer = setTimeout(
    () => fail('The sign-in link expired after ten minutes. Please reconnect.'),
    10 * 60_000,
  );
  step(
    2,
    `<div class="inside waiting"><div class="spinner"></div>
      <h2 id="auth-title" role="status">Approve access on FreshBooks</h2>
      <p class="intro" id="auth-note">Sign in and approve the request in the new tab. Keep this page open to finish connecting.</p>
      <div class="note">If you see a scope error, check the listed Read scopes in your FreshBooks app, save it, and start a new connection.</div>
    </div>
    <div class="actions"><button class="back" id="cancel">${icon('back')} Cancel connection</button></div>`,
  );
  on('#cancel', () => fail(''));
}

function availableRecords() {
  if (!accounts[businessIndex] || accounts[businessIndex].accountId) return allowed;
  return allowed.filter((id) => !scopesFor([id]).includes('user:account:read'));
}
const mapped = () => ['xero', 'qbo'].includes(format);
function configure(message = '') {
  const available = availableRecords();
  const allowMapping = available.includes('clients');
  if (!allowMapping && mapped()) format = 'csv';
  const businesses = accounts
    .map(
      (b, i) =>
        `<option value="${i}" ${businessIndex === i ? 'selected' : ''}>${html(b.name)}${b.role ? ' · ' + html(b.role) : ''}${b.baseCurrency ? ' · ' + html(b.baseCurrency) : ''}</option>`,
    )
    .join('');
  step(
    3,
    `<div class="inside export">
    <h2>${demo ? 'Try a sample export' : 'Choose your export'}</h2>
    <p class="intro">${demo ? 'Try all four formats with fictional data from Maple Studio.' : 'Prepare a download for one business at a time.'}</p>
    <div id="error" role="alert" hidden></div>
    ${demo ? '' : `<label for="business" class="field-label">Business</label><select id="business" class="field">${accounts.length > 1 ? '<option value="-1" disabled ' + (businessIndex === -1 ? 'selected' : '') + '>Choose a business</option>' : ''}${businesses}</select>`}
    ${available.length < allowed.length ? '<p class="note">FreshBooks returned no accounting ID for this business. Only project and time-related records may be available. Choose another business to see all record types.</p>' : ''}
    <fieldset><legend>File format</legend><div class="formats">
      ${Object.entries(preset)
        .map(
          ([id, [name, subtitle, ico]]) => `
        <label class="format">
          <input type="radio" name="format" value="${html(id)}" ${format === id ? 'checked' : ''} ${!allowMapping && ['xero', 'qbo'].includes(id) ? 'disabled' : ''}>
          <span class="format-icon ${html(id)}">${id === 'xero' ? 'xero' : id === 'qbo' ? 'qb' : icon(ico)}</span>
          <strong>${html(name)}</strong><small>${html(subtitle)}</small>
        </label>`,
        )
        .join('')}
    </div></fieldset>
    <div id="format-note" class="format-note"></div>
    <fieldset><legend>Records to include</legend>
      <div class="toggle-bar record-toggle"><span id="selection"></span><button type="button" class="link" id="toggle">Select all</button></div>
      <div class="checks" id="records"></div>
      <p class="fine" id="coverage"></p>
    </fieldset>
    </div>
    <div class="actions">
      <button class="back" id="finish">${icon(demo ? 'back' : 'close')} ${demo ? 'Exit sample' : 'Clear session'}</button>
      <button id="prepare" class="button">Prepare files ${icon('arrow')}</button>
    </div>`,
  );
  on('#finish', () => reset());
  if (!demo)
    $('#business').onchange = (event) => {
      businessIndex = Number(event.target.value);
      configure();
      $('#business').focus({ preventScroll: true });
    };
  function draw() {
    let note = '';
    if (format === 'xero')
      note =
        'Import contacts first, then invoices as drafts. Set accounts and tax rates in Xero. Settled invoices go to a review file.';
    if (format === 'qbo')
      note =
        'For QuickBooks Online US. Invoice import requires sales tax to be off. Settled and unsupported invoices go to a review file.';
    if (format === 'json')
      note = 'A single JSON file preserves the nested fields returned by FreshBooks.';
    if (format === 'csv')
      note =
        'One spreadsheet per record type, with separate tables for invoice and estimate lines.';
    if (!allowMapping) note += ' Allow access to clients to use the Xero and QuickBooks formats.';
    set(
      $('#format-note'),
      `<p>${html(note)}</p>` +
        (format === 'xero'
          ? `<label class="date-select">Date format <select class="field" id="date-format"><option ${dateFormat === 'MM/DD/YYYY' ? 'selected' : ''}>MM/DD/YYYY</option><option ${dateFormat === 'DD/MM/YYYY' ? 'selected' : ''}>DD/MM/YYYY</option></select></label>`
          : ''),
    );
    if ($('#date-format'))
      $('#date-format').onchange = (event) => {
        dateFormat = event.target.value;
      };
    const list = mapped()
      ? available.filter((id) => id === 'clients' || id === 'invoices')
      : available;
    const checked = mapped() ? ['clients', ...choices] : choices;
    set($('#records'), recordChoices('include', list, checked, mapped() ? ['clients'] : []));
    $('#toggle').hidden = mapped() || !list.length;
    $('#coverage').textContent = mapped()
      ? 'Clients are required for matching. Includes import instructions and reference JSON. Review totals before importing.'
      : 'Includes records returned by the FreshBooks API. Attachments and PDFs are excluded.';
    sync();
  }
  function sync() {
    const inputs = $$('[name=include]');
    const chosen = selected('include');
    $('#selection').textContent = chosen.length + ' of ' + inputs.length + ' selected';
    $('#toggle').textContent = inputs.length === chosen.length ? 'Clear all' : 'Select all';
    $('#prepare').disabled = !accounts[businessIndex] || !chosen.length;
  }
  for (const radio of $$('input[name=format]'))
    radio.onchange = () => {
      format = radio.value;
      draw();
    };
  $('#records').onchange = (event) => {
    const { value, checked } = event.target;
    choices = choices.filter((id) => id !== value);
    if (checked) choices.push(value);
    sync();
  };
  on('#toggle', () => {
    choices = selected('include').length === available.length ? [] : [...available];
    draw();
  });
  draw();
  if (message) errorMessage(message);
  on('#prepare', () => prepare(selected('include')));
}

async function prepare(ids) {
  const business = accounts[businessIndex];
  if (!business || !ids.length) return;
  const controller = (operation = new AbortController());
  const { signal } = controller;
  step(
    3,
    `<div class="inside waiting">
    <h2>Preparing your files</h2><p class="intro">${html(business.name)} · ${html(preset[format][0])}</p>
    <progress max="${Number(ids.length) + 1}" value="0" aria-label="Export progress"></progress>
    <p id="progress" role="status">${demo ? 'Loading sample records…' : 'Reading records directly from FreshBooks…'}</p>
    <button class="back" id="cancel">Cancel export</button></div>`,
  );
  on('#cancel', () => {
    controller.abort();
    operation = undefined;
    configure();
  });
  try {
    const data = demo
      ? Object.fromEntries(ids.map((id) => [id, SAMPLE[id]]))
      : await exportRecords(session.request, business, ids, {
          signal,
          onProgress: ({ label, index, total, page, pages, count: rows }) => {
            if (signal.aborted) return;
            $('progress').value = index - 1 + (pages ? page / pages : 0);
            $('#progress').textContent =
              `${index} of ${total} · ${label} · page ${page}${pages ? ' of ' + pages : ''} · ${count(rows)} records`;
          },
        });
    if (signal.aborted) return;
    $('progress').value = ids.length;
    $('#progress').textContent = 'Creating your download on this device…';
    await new Promise((resolve) => setTimeout(resolve, 35));
    if (signal.aborted) return;
    const { files, warnings } = buildExport(data, format, {
      dateFormat: format === 'xero' ? dateFormat : 'MM/DD/YYYY',
    });
    const total = Object.values(data).reduce((sum, records) => sum + records.length, 0);
    const blob =
      files.length === 1
        ? new Blob([files[0].content], { type: files[0].type })
        : await makeZip(files, { signal });
    if (signal.aborted) return;
    const prefix =
      'freshexport-' + (demo ? 'sample-' : '') + new Date().toISOString().slice(0, 10) + '-';
    const name = prefix + (files.length === 1 ? files[0].name : format + '.zip');
    operation = undefined;
    showFiles({ name, blob, total, files, warnings, business });
  } catch (error) {
    if (signal.aborted) return;
    operation = undefined;
    if (error.status === 401) {
      clear();
      return connect('Your access expired. Check your credentials and connect again.');
    }
    configure(
      error.resourceId
        ? error.message + ' No partial file was created.'
        : 'Could not create these files. Try fewer records or a different format. No partial file was created.',
    );
  }
}

function humanSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
function showFiles({ name, blob, total, files, warnings, business }) {
  const extension = name.split('.').at(-1).toUpperCase();
  step(
    3,
    `<div class="inside ready">
    <div class="spot mint">${icon('check')}</div>
    <h2>${demo ? 'Your sample is ready' : 'Your export is ready'}</h2>
    <p class="intro">${html(business.name)} · ${count(total)} ${total === 1 ? 'record' : 'records'} · ${files.length} ${files.length === 1 ? 'file' : 'files'}</p>
    ${warnings.length ? `<div class="note"><strong>Before you import</strong>${warnings.map((w) => `<p>${html(w)}</p>`).join('')}</div>` : ''}
    <div class="download-info">${icon('file')} <span>${html(name)}</span><small>${humanSize(blob.size)}</small></div>
    <a id="download" class="button" download="${html(name)}">${icon('download')} Download ${html(extension)}</a>
    ${files.length > 1 ? `<details><summary>Download individual files ${icon('down')}</summary><ul class="file-list">${files.map((f, i) => `<li><a data-file="${i}" download="${html(f.name)}">${html(f.name)} ${icon('download')}</a></li>`).join('')}</ul></details>` : ''}
    <p class="fine">${icon('lock')}<span>Files are unencrypted. Keep downloads in a secure location. Clearing your session won’t delete downloaded files.</span></p>
    </div>
    <div class="actions"><button id="again" class="back">${icon('back')} Another export</button><button id="finish" class="button light">${demo ? 'Exit sample' : 'Clear session'}</button></div>`,
  );
  const links = [];
  function attach(link, source) {
    const url = URL.createObjectURL(source);
    links.push(url);
    link.href = url;
  }
  attach($('#download'), blob);
  const picker = $('.ready details');
  picker?.addEventListener(
    'toggle',
    () => {
      if (!picker.open || !picker.isConnected) return;
      for (const link of picker.querySelectorAll('[data-file]')) {
        const f = files[Number(link.dataset.file)];
        attach(link, new Blob([f.content], { type: f.type }));
      }
    },
    { once: true },
  );
  disposeDownload = () => {
    for (const url of links) URL.revokeObjectURL(url);
    disposeDownload = undefined;
  };
  on('#again', () => configure());
  on('#finish', () => reset());
}

function clear() {
  pending?.(true);
  operation?.abort();
  operation = undefined;
  session?.clear();
  session = undefined;
  accounts = [];
  businessIndex = 0;
  demo = false;
  disposeDownload?.();
}
function reset(move = true) {
  clear();
  allowed = [...all];
  choices = [...initial];
  format = 'csv';
  dateFormat = 'MM/DD/YYYY';
  setup(move);
}
on('#try-sample', () => {
  clear();
  allowed = [...all];
  choices = [...initial];
  demo = true;
  accounts = [{ name: 'Maple Studio', accountId: 'sample' }];
  configure();
});
window.addEventListener('pagehide', () => reset(false));
window.addEventListener('pageshow', (e) => {
  if (e.persisted) reset(false);
});
setup();
