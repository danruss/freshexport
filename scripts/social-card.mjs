// Rebuild the social preview from this checkout's artwork. No network or account data.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { icon } from '../src/icons.js';

const asset = (name) => new URL('../public/' + name, import.meta.url);
async function source(name, mime = 'image/svg+xml') {
  const bytes = await readFile(asset(name));
  return 'data:' + mime + ';base64,' + bytes.toString('base64');
}

const browser = await chromium.launch(
  process.env.PW_CHANNEL === 'chromium' ? {} : { channel: process.env.PW_CHANNEL || 'chrome' },
);
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
    offline: true,
  });
  await page.setContent(`<!doctype html>
    <meta charset="utf-8">
    <style>
      @font-face{font-family:Manrope;src:url("${await source('fonts/manrope.woff2', 'font/woff2')}");font-weight:200 800}
      @font-face{font-family:DM;src:url("${await source('fonts/dm-sans.woff2', 'font/woff2')}");font-weight:100 1000}
      *{box-sizing:border-box}
      body{margin:0;color:#142947;background:linear-gradient(110deg,#f7faff 30%,#e5f0ff);height:630px;font:500 28px DM;overflow:hidden}
      .dots{position:absolute;inset:0;background:radial-gradient(circle,#8eb2ed 1.6px, transparent 2px) 0 0 / 26px 26px;mask-image:linear-gradient(to left,#0007,transparent 49%)}
      .halo{position:absolute;border-radius:50%;width:508px;height:508px;top:61px;right:20px;background:radial-gradient(#c6dbff 30%,#dbeaff66 70%);border:2px solid #fff9}
      .art{position:absolute;width:636px;top:120px;right:-36px;transform:rotate(-5deg);mask-image:linear-gradient(to right,transparent 9%,#000 13%,#000 90%,transparent 94%)}
      .brand{position:absolute;left:68px;top:58px;display:flex;align-items:center;gap:15px;font:800 39px Manrope;letter-spacing:-1.8px}
      .brand img{width:57px}
      h1{font:800 79px/1.1 Manrope;letter-spacing:-4.3px;position:absolute;left:66px;top:181px;margin:0}
      strong{font-weight:inherit;color:#1c55df}
      p{position:absolute;left:70px;top:380px;margin:0;font-size:31px;letter-spacing:-.85px;color:#385377}
      footer{position:absolute;bottom:57px;left:69px;display:flex;align-items:center;gap:12px;color:#096e57;font-size:26px;font-weight:680;letter-spacing:-.45px}
      footer svg{width:34px;height:34px}
    </style>
    <div class="dots"></div>
    <div class="halo"></div>
    <img class="art" src="${await source('files.svg')}" alt="">
    <div class="brand"><img src="${await source('mark.svg')}" alt="">FreshExport</div>
    <h1>Export your<br><strong>FreshBooks</strong> data</h1>
    <p>CSV, JSON, Xero &amp; QuickBooks Online</p>
    <footer>${icon('shield')} Runs in your browser</footer>`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  await page.screenshot({ path: fileURLToPath(asset('share-v1.png')) });
} finally {
  await browser.close();
}
