import { verifyArchive } from '../test/verify-archive.js';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { SAMPLE } from '../src/sample.js';
import { buildExport } from '../src/formats.js';

async function visit(page, baseURL) {
  const external = [];
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === new URL(baseURL).origin && request.method() === 'GET')
      return route.continue();
    external.push(new URL(request.url()).origin);
    return route.abort();
  });
  const response = await page.goto('/');
  await page.locator('#continue').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return {
    response,
    check() {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}
async function getFile(page, selector) {
  const pending = page.waitForEvent('download');
  await page.locator(selector).click();
  const download = await pending;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

test('the static deployment enforces isolation and links to both Freshbos projects', async ({
  page,
  baseURL,
}) => {
  const { response, check } = await visit(page, baseURL);
  const headers = response.headers();
  // Hard-coded on purpose: weakening public/_headers must also mean editing this test.
  const isolation = {
    'content-security-policy':
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src https://api.freshbooks.com; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; worker-src 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'cross-origin-opener-policy': 'same-origin-allow-popups',
    'cross-origin-resource-policy': 'same-origin',
    'cache-control': 'no-store, no-transform',
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
  };
  for (const path of ['/', '/callback/', '/unknown-freshexport-path', '/src/app.js']) {
    const served = path === '/' ? headers : (await page.request.get(path)).headers();
    for (const [name, value] of Object.entries(isolation)) {
      expect(served[name], name + ' on ' + path).toBe(value);
    }
  }
  for (const link of ['danruss/freshbos-docker', 'wesbos/freshbos', 'danruss/freshexport']) {
    await expect(page.locator('a[href="https://github.com/' + link + '"]').first()).toBeVisible();
  }
  await expect(page.locator('header a[href^="mailto:"]')).toHaveCount(0);
  await expect(page.locator('a[href^="mailto:"]')).toHaveAttribute(
    'href',
    'mailto:info@escalantecloud.com?subject=Consulting%20inquiry%20from%20FreshExport',
  );
  await expect(page.locator('#uri')).toHaveValue(baseURL + '/callback/');
  // Intercept the clipboard API so this test never changes the host clipboard.
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    }),
  );
  await page.locator('#copy').click();
  await expect(page.locator('#copy')).toContainText('Copied');
  expect(await page.evaluate(() => window.copied)).toBe(baseURL + '/callback/');
  await expect(page.locator('#local-question')).toContainText('local copy');
  await page.locator('[data-modal=local]').click();
  const setup = page.getByRole('dialog');
  await expect(setup).toContainText('npm start');
  await expect(setup.locator('a[href="https://127.0.0.1:8788/"]')).toBeVisible();
  await page.locator('#copy-local').click();
  expect(await page.evaluate(() => window.copied)).toBe(
    'git clone https://github.com/danruss/freshexport.git\ncd freshexport\ndocker compose up --build',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: /Create App in FreshBooks/ })).toHaveAttribute(
    'href',
    'https://my.freshbooks.com/#/developer/new',
  );
  await page.locator('#scopes summary').click();
  await expect(page.locator('#scopes li')).toHaveCount(16);
  expect(
    (await page.locator('#scopes li').allTextContents()).every((t) =>
      /^user:[a-z_]+:read$/.test(t.trim()),
    ),
  ).toBeTruthy();
  await page.locator('[data-modal=privacy]').first().click();
  await expect(page.getByRole('dialog')).toContainText('Cloudflare');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.locator('.help').click();
  await expect(page.getByRole('dialog')).toContainText('scope is invalid');
  await page.keyboard.press('Escape');
  check();
});

for (const format of ['csv', 'json', 'xero', 'qbo']) {
  test('sample ' + format + ' downloads use only the browser', async ({ page, baseURL }) => {
    const { check } = await visit(page, baseURL);
    await page.locator('#try-sample').click();
    await page.locator('[name=format][value=' + format + ']').check();
    const generic = ['csv', 'json'].includes(format);
    if (generic) {
      await page.locator('#toggle').click();
      await expect(page.locator('[name=include]:checked')).toHaveCount(17);
      await page.locator('#toggle').click();
      await expect(page.locator('#prepare')).toBeDisabled();
      await page.locator('#toggle').click();
    } else {
      await expect(page.locator('[name=include]')).toHaveCount(2);
      await expect(page.locator('[name=include][value=clients]')).toBeDisabled();
    }
    if (format === 'xero') await page.locator('#date-format').selectOption('DD/MM/YYYY');
    await page.locator('#prepare').click();
    const primary = await getFile(page, '#download');
    const records = generic ? SAMPLE : { clients: SAMPLE.clients, invoices: SAMPLE.invoices };
    const unpacked = buildExport(records, format, {
      dateFormat: format === 'xero' ? 'DD/MM/YYYY' : 'MM/DD/YYYY',
    }).files;
    expect(primary.name).toContain('freshexport-sample-');
    if (format === 'json') {
      expect(JSON.parse(primary.bytes.toString())).toEqual(SAMPLE);
    } else {
      expect(primary.name.endsWith('.zip')).toBe(true);
      expect(primary.bytes.readUInt32LE(0)).toBe(0x04034b50);
      expect(primary.bytes.readUInt16LE(primary.bytes.length - 12)).toBe(unpacked.length);
      await page.locator('.ready summary').click();
      await verifyArchive(new Blob([primary.bytes], { type: 'application/zip' }), unpacked);
      await expect(page.locator('[data-file]')).toHaveCount(unpacked.length);
      // Check single-file download links too. Chromium throttles rapid batches of downloads.
      for (const file of [unpacked[0], unpacked[1], unpacked.at(-1)]) {
        expect(primary.bytes.includes(file.name)).toBe(true);
        const result = await getFile(page, 'a[download="' + file.name + '"]');
        expect(result.name).toBe(file.name);
        expect(result.bytes.equals(Buffer.from(file.content, 'utf8'))).toBe(true);
      }
    }
    await page.locator('#again').click();
    await expect(page.locator('[name=format]:checked')).toHaveValue(format);
    await page.locator('#finish').click();
    await expect(page.locator('#uri')).toBeVisible();
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    check();
  });
}

test('no horizontal scrolling on small screens or desktops, including expanded scopes', async ({
  page,
  baseURL,
}) => {
  const { check } = await visit(page, baseURL);
  const assertFits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    expect(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.steps,.panel,.copybox,.instructions,.hero, .scope-list,.top nav,.checks',
          ),
        ]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      ),
    ).toEqual([]);
  };
  for (const width of [320, 375, 390, 600, 768, 910, 944, 1280, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    await page.locator('#scopes summary').click();
    await assertFits();
    await page.locator('#continue').click();
    await page.locator('.access summary').click();
    await assertFits();
    await page.locator('#try-sample').click();
    await assertFits();
    await page.locator('#finish').click();
  }
  check();
});

test('key screens meet automated WCAG A and AA checks', async ({ page, baseURL }) => {
  const { check } = await visit(page, baseURL);
  for (const selector of [
    null,
    '.privacy [data-modal=privacy]',
    '.privacy [data-modal=local]',
    '#continue',
    '#try-sample',
    '[name=format][value=xero]',
    '#prepare',
  ]) {
    if (selector) await page.locator(selector).click();
    if (selector === '#prepare') await page.locator('#download').waitFor();
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect
      .soft(
        violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]),
        selector || 'setup',
      )
      .toEqual([]);
    if (selector?.includes('privacy')) await page.keyboard.press('Escape');
  }
  check();
});
