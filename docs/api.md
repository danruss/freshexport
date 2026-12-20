# FreshBooks export coverage

FreshExport asks FreshBooks for the selected record types in one business. A list export contains the fields FreshBooks returns for those pages. Keep a copy of the original records before preparing files for a new accounting system.

## Setting up access

1. [Create a new app in FreshBooks](https://my.freshbooks.com/#/developer/new) for your own use. Give it a recognizable name.
2. Paste the exact HTTPS redirect URI from FreshExport, including its trailing slash. FreshBooks describes the redirect and consent steps in its [authentication guide](https://www.freshbooks.com/api/authentication).
3. Enable only the **Read** scopes shown in FreshExport. Leave **MCP** and **Write** off. For all supported records, use the two setup scopes and all the scopes in the table below.
4. Save the app, then enter the client ID and client secret into FreshExport and connect. Choose the correct business if your account has more than one.

If FreshBooks reports that a scope is invalid, unknown or malformed, compare your app's enabled Read scopes with the list shown before connecting. One missing scope can prevent the entire connection. Save the changes and start a new connection. If you already authorized the app with different permissions, [FreshBooks requires a new authorization after revoking the previous grant](https://www.freshbooks.com/api/scopes).

## Can a link select the permissions for me?

FreshBooks [documents selecting scopes in the developer portal](https://www.freshbooks.com/api/how-to-find-the-right-scopes-for-your-app). It publishes no query parameter for preselecting the Create App checkboxes. The [OAuth server’s scope list](https://auth.freshbooks.com/.well-known/oauth-authorization-server) includes `mcp:all:read` for the MCP connector. FreshExport calls the REST API, which uses individual permissions such as [`user:invoices:read`](https://www.freshbooks.com/api/invoices).

When you click **Connect FreshBooks**, FreshExport [sends the selected scopes](../src/oauth.js) in the `scope` query parameter of the authorization URL. The app must already have those permissions enabled. FreshExport then [exchanges the approved code](https://www.freshbooks.com/api/authentication) via POST. Keep the redirect URI free of query parameters and never put a client secret or access token in a URL.

## Scope and record reference

FreshExport uses `user:profile:read` to discover [business memberships](https://www.freshbooks.com/api/identity_model) and includes `user:account:read` for accounting requests. Projects, services and time entries use the business ID. The other lists use the account ID. FreshExport keeps the profile out of exported records.

| FreshBooks list and API reference                                       | Export key          | Read scope                                       |
| ----------------------------------------------------------------------- | ------------------- | ------------------------------------------------ |
| [Clients](https://www.freshbooks.com/api/clients)                       | `clients`           | `user:clients:read`                              |
| [Invoices](https://www.freshbooks.com/api/invoices)                     | `invoices`          | `user:invoices:read`                             |
| [Estimates](https://www.freshbooks.com/api/estimates)                   | `estimates`         | `user:estimates:read`                            |
| [Payments](https://www.freshbooks.com/api/payments)                     | `payments`          | `user:payments:read`                             |
| [Expenses](https://www.freshbooks.com/api/expenses)                     | `expenses`          | `user:expenses:read`                             |
| [Expense categories](https://www.freshbooks.com/api/expense_categories) | `expenseCategories` | `user:expenses:read`                             |
| [Items](https://www.freshbooks.com/api/items)                           | `items`             | `user:billable_items:read`                       |
| [Taxes](https://www.freshbooks.com/api/taxes)                           | `taxes`             | `user:taxes:read`                                |
| [Projects](https://www.freshbooks.com/api/project)                      | `projects`          | `user:projects:read`                             |
| [Services](https://www.freshbooks.com/api/services)                     | `services`          | `user:billable_items:read`                       |
| [Time entries](https://www.freshbooks.com/api/time_entries)             | `timeEntries`       | `user:time_entries:read`                         |
| [Bills](https://www.freshbooks.com/api/bills)                           | `bills`             | `user:bills:read`                                |
| [Bill payments](https://www.freshbooks.com/api/bill_payments)           | `billPayments`      | `user:bill_payments:read`                        |
| [Vendors](https://www.freshbooks.com/api/vendors)                       | `billVendors`       | `user:bill_vendors:read`                         |
| [Credit notes](https://www.freshbooks.com/api/credits)                  | `creditNotes`       | `user:credit_notes:read` and `user:clients:read` |
| [Other income](https://www.freshbooks.com/api/other_income)             | `otherIncomes`      | `user:other_income:read`                         |
| [Recurring invoices](https://www.freshbooks.com/api/invoice_profiles)   | `invoiceProfiles`   | `user:invoices:read`                             |

The [Credits reference](https://www.freshbooks.com/api/credits) names the client scope. FreshBooks also documents a [credit note scope](https://www.freshbooks.com/api/webhooks). FreshExport includes both for credit notes. Different resources share several scopes, so 17 record types use 16 distinct Read scopes in total.

## What to check before importing

- FreshExport uses [FreshBooks list requests](https://www.freshbooks.com/api/parameters) with up to 100 rows per page. It explicitly requests lines for invoices, estimates and recurring invoices, the next issue date for recurring invoices, and the category for expenses. Other nested information depends on the fields FreshBooks sends.
- FreshBooks controls record visibility based on your role, account features and the list's default filters. The exporter does not request deleted records, running timers, attachment files or PDFs. Check archived records and account-specific features directly in FreshBooks.
- Changes during an export can move rows between pages. Avoid editing during the export, then compare the downloaded counts and amounts with FreshBooks before importing. Keep the files private, even after disconnecting.
- If a record type is unavailable or FreshBooks returns inconsistent pages, the export stops. Check access, choose a smaller selection if needed and try again. Each request gets up to two retries for temporary failures. A long rate limit requires a later attempt.
- The browser holds the selected records in memory during conversion. Very large exports can exceed available memory. Export fewer record types at once. Each type has a 10,000-page safety limit.

## Developer checks

The [client](../src/freshbooks.js) receives a read-only `request(path, { signal })` function. Its path is relative to the FreshBooks API origin. The function returns decoded JSON or throws a sanitized error with a numeric `status` and optional `retryAfterMs`. Page progress contains only labels, record-type keys and counts.

Run `node --test test/freshbooks.test.js test/oauth.test.js` to check the routes, permissions, pagination, retries and cancellation with synthetic data. No FreshBooks credentials are required.
