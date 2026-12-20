# FreshExport

[Run FreshExport locally](#run-freshexport-locally) · [Export your records](#export-your-records) · [Formats](#choose-a-format) · [Privacy](#privacy-and-trust) · [Troubleshooting](#troubleshooting) · [Development](#local-development)

[Open FreshExport](https://freshexport.escvt.com/) to download FreshBooks records directly in your browser. The site walks you through creating your own FreshBooks developer app, connecting it with read-only permissions, selecting one business, and preparing your files.

Choose **Use sample data** to try every format without signing in. The sample contains 36 fictional records across 17 record types, including invoices, estimates, clients, time entries, expenses and bills.

## Run FreshExport locally

**Not comfortable running this export online?** You can serve the app and receive the sign-in callback on your own computer. The local version includes the same browser code, fonts, and sample records. Real exports still require a connection to FreshBooks. You don't need a Cloudflare account.

### Start with Docker

Install Git and start Docker with Compose v2. Run these commands in a terminal.

```sh
git clone https://github.com/danruss/freshexport.git
cd freshexport
docker compose up --build
```

Leave the terminal open. Docker builds the image on first use and publishes HTTPS only on `127.0.0.1:8788`. It uses no data volumes. If you use the [Freshbos Apple Silicon helper](https://github.com/danruss/freshbos-docker#apple-silicon-mac), replace the last command with `docker --context colima-freshbos compose up --build`.

### Start without Docker

If you have Node.js 22.15+ and OpenSSL 3 or later, use these commands instead.

```sh
git clone https://github.com/danruss/freshexport.git
cd freshexport
npm start
```

This uses Node's built-in HTTPS server. You can also run `node scripts/local.mjs` directly. Neither command requires a package install.

### Connect and export

1. Visit [https://127.0.0.1:8788/](https://127.0.0.1:8788/) on the computer running FreshExport. Prefer **Use sample data** for a first test.
2. [FreshBooks requires an HTTPS callback](https://www.freshbooks.com/api/authentication). The local server generates a temporary self-signed certificate and prints its SHA-256 fingerprint at startup. Your browser may warn that it cannot confirm the issuer. Check the certificate details against the terminal. Only proceed for this loopback address if the fingerprints match. If you cannot verify the certificate, stop and use a trusted local certificate instead.
3. Follow [Export your records](#export-your-records) in the **local tab**. Register the exact local redirect URI in your dedicated FreshBooks developer app, including the final slash.

   ```text
   https://127.0.0.1:8788/callback/
   ```

4. When finished, save your downloads securely, click **Clear session**, then press **Ctrl+C** in the terminal. You can remove the stopped container with `docker compose down` from this folder.

**Returning later?** From the `freshexport` folder, run `git pull --ff-only` to update, then run your chosen start command. A new temporary certificate is generated each time the server starts. The local server does not log URLs, store exports or change your computer’s trust settings.

**Already have a trusted local certificate?** For the Node option, set `FRESH_CERT` and `FRESH_KEY` to the paths of your PEM certificate and private key outside this repository. The certificate must cover the IP address `127.0.0.1`. If the port is in use, set `FRESH_PORT` to a free port for Node, then use the exact redirect URI displayed by the local page.

## Export your records

1. [Create a new app in FreshBooks](https://my.freshbooks.com/#/developer/new) with a unique name. If sign-in takes you to [FreshBooks Developer](https://my.freshbooks.com/#/developer), choose **Create App**. Use a dedicated app for exports. Reusing credentials from another integration can interfere with its authorization.
2. Copy the redirect URI from the first screen. For the hosted site it is `https://freshexport.escvt.com/callback/`. Include the last slash.
3. Enable only the [16 Read scopes for a full export](docs/api.md#scope-and-record-reference), leave **MCP** and **Write** off, and save. For clients and invoices alone, select just `user:profile:read`, `user:account:read`, `user:clients:read` and `user:invoices:read`. FreshBooks selects the profile scope by default.
4. Enter the Client ID and Client Secret in FreshExport. Expand **Limit read access** if you want to request fewer permissions. For example, choose **Clients & invoices only** when preparing an accounting import.
5. Click **Connect FreshBooks** and approve the request on FreshBooks in the new tab. Leave the original tab open. Enter your FreshBooks password only on FreshBooks.
6. Select a business, choose a format and check the record types. Click **Prepare files**. Review any warnings and download the file or ZIP. You can also download individual files.
7. Compare counts and balances with the source before importing. Use **Clear session** when done, protect your downloads and revoke the app in [FreshBooks Integrations](https://my.freshbooks.com/#/integrations) when you no longer need it.

## Choose a format

| Output                 | What you get                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV                    | UTF-8 tables for spreadsheets. Nested fields use dotted names. Invoice, bill and estimate line items get separate tables when present.          |
| JSON                   | One file with the selected records, including arrays and nested values.                                                                         |
| Xero                   | Contact and draft sales invoice CSVs, a choice of date format, import steps and a reference JSON file. Set account codes and tax rates in Xero. |
| QuickBooks Online (US) | Customer and USD invoice CSVs, import steps and a reference JSON file. The US invoice importer requires sales tax to be off.                    |

The accounting presets cover clients and invoices. They flag settled, part-paid, disputed, ambiguous and other unsupported entries for separate review in `review.csv`. Complete selected records remain in `reference.json`. Start with a small batch, read the included `README.txt` and check totals before accepting imports. These are manual import templates. FreshExport never submits your data to another accounting service.

See [field mappings, limits and vendor instructions](docs/formats.md) and [API coverage](docs/api.md). This tool exports records returned by the selected list APIs. Attachments, PDFs, bank feeds, deleted records and a fully restorable backup are outside the scope of the export. Large selections use local memory. Try one record type at a time if needed.

## Privacy and trust

- **No export server.** On the hosted version, Cloudflare serves static HTML, JavaScript, CSS, fonts and illustrations. The browser exchanges the authorization code directly with FreshBooks and calls its API over HTTPS. The site's host does not receive your client secret, access or refresh tokens, accounting records or generated files.
- **Sign-in redirect.** The hosted site uses Cloudflare for web requests. The local version receives the callback on your own computer. The callback URL can include a short-lived one-use authorization code and a random state value. The [callback](public/return.js) strips the query from the address bar and passes the response to the original tab over a same-origin [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API). The original tab checks the exact return URI, the random state and a ten-minute limit before exchanging the code. A code alone is insufficient to make API calls.
- **Temporary session.** The app keeps credentials and data in memory. There are no analytics scripts, third-party assets, app cookies, browser databases or persistent token caches. Session clearing discards the local connection and releases download URLs. It does not revoke provider access or delete files you already saved.
- **Browser protections.** [Response headers](public/_headers) block framing and external scripts and restrict [scripted connections](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src) to the FreshBooks API. The JSON and ZIP downloads are unencrypted. Use a trusted browser and device. Browser extensions, password managers, history, logs, synced folders and downloaded files are outside FreshExport’s control.
- **Verify the code.** Review [OAuth and API access](src/oauth.js), [record collection](src/freshbooks.js), [conversion](src/formats.js) and [archive generation](src/archive.js). Like any hosted app, the delivered code depends on the hosting account. You can run your own copy on an HTTPS origin you trust.

## Troubleshooting

- **Invalid, unknown or malformed scope.** A single missing scope can block authorization. Compare your app with the expanded scope list, save it and start a fresh connection. If you previously granted a different set, revoke that app’s grant and authorize again. See [FreshBooks scopes](https://www.freshbooks.com/api/scopes).
- **Wrong redirect or an expired link.** Copy the exact current HTTPS URI into FreshBooks. Reconnect from the original tab rather than reusing an old authorization link. See [FreshBooks authentication](https://www.freshbooks.com/api/authentication).
- **Sign-in tab does not return.** Use an up-to-date browser with pop-ups allowed. Both tabs must be in the same browser profile. Avoid embedded browsers. Cancel and reconnect after fixing settings.
- **Missing business, denied or unavailable resource.** Check your account role, app permissions and subscription features. Deselect the unavailable record type and retry. A failed page stops the export so a partial result cannot be mistaken for a complete download.
- **Reporting a problem.** Include the step and a redacted error. Never post app credentials, tokens, authorization URLs, exported files, identifiers or actual financial records.

## Local development

Use Node.js 22.15+ and npm. Google Chrome is the default local browser for Playwright.

```sh
git clone https://github.com/danruss/freshexport.git
cd freshexport
npm ci
npm run dev
```

The app compiles to static files in `dist/`. This HTTP preview supports sample data and mocked sign-in. For real connections, use the [local HTTPS server](#run-freshexport-locally). For your own HTTPS deployment, update the canonical URL, public links and route configuration. The UI derives its redirect URI from the current origin.

```sh
npm test
npm run verify
FRESH_TEST_HTTPS=1 npm run test:e2e
```

The first command runs unit tests. The second runs them plus the browser suite against an isolated local Wrangler instance. The third exercises the same suite over local HTTPS with a temporary certificate and requires OpenSSL. OAuth, rate limiting, token rotation, account selection, pagination, denied requests, file contents and clearing the session use synthetic data. Sample downloads are checked byte for byte. The suite also covers mobile layouts and automated accessibility checks. No account keys are required. To use Playwright’s Chromium instead of Chrome, run `npx playwright install chromium` and then `PW_CHANNEL=chromium npm run verify`.

### Link previews

The [1200 × 630 sharing image](public/share-v1.png) and the Open Graph and X card tags in [the home page](public/index.html) work without JavaScript. To refresh the image, run `npm run social-card` with Chrome installed. The script renders the artwork offline from this repository. For a new version, change the filename in the generator, the asset list, and the social tags so platforms can fetch the new image.

## Deploy on Cloudflare

The [Wrangler configuration](wrangler.jsonc) serves only [static assets](https://developers.cloudflare.com/workers/static-assets/). It targets the exact [proxied zone route](https://developers.cloudflare.com/workers/configuration/routing/routes/) `freshexport.escvt.com/*`, which takes precedence over the existing wildcard route for that zone. A different host needs its own proxied DNS record and route. Do not deploy any secrets. Disable analytics injection and URL query logging on any other proxy you use.

```sh
npx wrangler login
npm run verify
npm run deploy
npm run verify:live
```

The final command compares the hosted files with the local build and checks that every header in `public/_headers` is served exactly as written, including on the callback. For a different deployment run `npm run verify:live -- https://your-host.example/`. The build checks the contents of `public/` against [the shared asset list](scripts/assets.mjs) and `_headers`. Missing or unlisted files stop publication. The [bundled fonts](public/fonts/) are the Latin variable-weight files from Fontsource DM Sans 5.3.1 and Manrope 5.3.2. The test and deployment tools are pinned in the npm lockfile.

## Related projects and help

- [Freshbos for Docker and Tailscale](https://github.com/danruss/freshbos-docker) runs the accounting app locally with private tailnet access.
- [Original Freshbos](https://github.com/wesbos/freshbos) is the upstream project. It has its own direct FreshBooks importer.

For help with **local AI**, **AI in regulated industries** or **Tailscale**, [contact Escalante Cloud](mailto:info@escalantecloud.com?subject=FreshExport%20consulting).

FreshExport is independent of FreshBooks, Xero and Intuit.
