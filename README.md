# FreshExport

[Open FreshExport](https://freshexport.escvt.com/) to download FreshBooks records directly in your browser. The site walks you through creating your own FreshBooks developer app, connecting it with read-only permissions, selecting one business, and preparing your files.

Choose **Use sample data** to try every format without signing in. The sample contains 36 fictional records across 17 record types, including invoices, estimates, clients, time entries, expenses and bills.

## Export your records

1. In [FreshBooks Developer](https://my.freshbooks.com/#/developer), create a **new app** with a unique name. Use a dedicated app for exports. Reusing credentials from another integration can interfere with its authorization.
2. Copy the redirect URI from the first screen. For the hosted site it is `https://freshexport.escvt.com/callback/`. Include the last slash.
3. For all export options, enable **every Read scope**, leave Write off and save. For a smaller export, you can enable only the listed scopes for your selection. See [all 16 scopes and supported record types](docs/api.md).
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

- **No export server.** Cloudflare serves static HTML, JavaScript, CSS, fonts and illustrations. The browser exchanges the authorization code directly with FreshBooks and calls its API over HTTPS. The site's host does not receive your client secret, access or refresh tokens, accounting records or generated files.
- **Sign-in redirect.** As with other hosted pages, Cloudflare handles web requests and network metadata. The callback URL can include a short-lived one-use authorization code and a random state value. The [callback](public/return.js) strips the query from the address bar and passes the response to the original tab over a same-origin [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API). The original tab checks the exact return URI, the random state and a ten-minute limit before exchanging the code. A code alone is insufficient to make API calls.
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

The app compiles to static files in `dist/`. Local HTTP supports the sample flow and mocked sign-in. FreshBooks requires a public HTTPS redirect for real connections. For your own HTTPS deployment, update the canonical URL, public links and route configuration. The UI derives its redirect URI from the current origin.

```sh
npm test
npm run verify
```

The first command runs unit tests. The second runs them plus the browser suite against an isolated local Wrangler instance. OAuth, rate limiting, token rotation, account selection, pagination, denied requests, file contents and clearing the session use synthetic data. Sample downloads are checked byte for byte. The suite also covers mobile layouts and automated accessibility checks. No account keys are required. To use Playwright’s Chromium instead of Chrome, run `npx playwright install chromium` and then `PW_CHANNEL=chromium npm run verify`.

## Deploy on Cloudflare

The [Wrangler configuration](wrangler.jsonc) serves only [static assets](https://developers.cloudflare.com/workers/static-assets/). It targets the exact [proxied zone route](https://developers.cloudflare.com/workers/configuration/routing/routes/) `freshexport.escvt.com/*`, which takes precedence over the existing wildcard route for that zone. A different host needs its own proxied DNS record and route. Do not deploy any secrets. Disable analytics injection and URL query logging on any other proxy you use.

```sh
npx wrangler login
npm run verify
npm run deploy
npm run verify:live
```

The final command compares the hosted files with the local build and checks response headers, including on the callback. For a different deployment run `npm run verify:live -- https://your-host.example/`. The build copies only public assets, selected browser modules and the locally served DM Sans and Manrope variable fonts with their license files. All tools and fonts are pinned in the npm lockfile.

## Related projects and help

- [Freshbos for Docker and Tailscale](https://github.com/danruss/freshbos-docker) runs the accounting app locally with private tailnet access.
- [Original Freshbos](https://github.com/wesbos/freshbos) is the upstream project. It has its own direct FreshBooks importer.

For help with **local AI**, **AI in regulated industries** or **Tailscale**, [contact Escalante Cloud](mailto:info@escalantecloud.com?subject=FreshExport%20consulting). If the tool helped, [buy me a coffee by email](mailto:info@escalantecloud.com?subject=I%27d%20like%20to%20buy%20you%20a%20coffee%20for%20FreshExport).

FreshExport is independent of FreshBooks, Xero and Intuit.
