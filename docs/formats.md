# Export formats

Use **JSON** for a copy of the selected FreshBooks API records, including nested objects, arrays and null values. The file can contain private notes, links and client information. Keep downloads in protected storage. This export covers the records returned by the selected list endpoints. It does not include attachment files or a restorable copy of the entire account.

## CSV tables

Each resource gets its own UTF-8 CSV file. Nested fields use dotted headings such as `amount.amount` and `amount.code`. A backslash escapes literal dots and backslashes in field names. For documents with line items, join the separate `-lines.csv` table using `parent_id` or `parent_row`, the one-based position in the parent table excluding the header. Other arrays use JSON within their cells. Empty fields can represent missing, null or empty values.

Import columns as text in your spreadsheet to preserve leading zeros, date order and long identifiers. FreshExport prefixes formula-like cells with an apostrophe, including international phone numbers that start with a plus sign. Standard negative decimal amounts stay numeric. The guard covers the start of each cell. Import with a comma as the delimiter instead of double-clicking the file: a spreadsheet set to split on semicolons can break a quoted cell apart and treat a later piece as a formula. Check spreadsheet settings before opening outside data. [OWASP explains why formula handling varies by spreadsheet and can change after saving.](https://community.owasp.org/attacks/CSV_Injection)

## Accounting import files

Choose **Clients** first. Add **Invoices** if you also want invoice templates. FreshExport builds CSVs for review and manual import. Nothing is submitted to an accounting service.

1. Read `README.txt` in the download. Compare fields with the current import template for your region.
2. Use only the numbered customer or contact files for the first import. Check names against existing contacts. Test a few records before importing larger batches.
3. Review the numbered invoice files and compare each total, currency, tax, discount and due date with FreshBooks. Import only invoices you intend to add as new records.
4. Check `review.csv` if present. It lists records excluded from the numbered files and gives a reason for each. The complete selected FreshBooks records, including every excluded record, remain in `reference.json`.

Neither destination receives payment history or credits through these invoice templates. To avoid reopening settled balances or duplicating revenue, **both presets exclude invoices with detected payments, partially paid balances, applied credits, paid status or a difference between the original total and the outstanding balance**. Reconcile these records separately. Other reasons for review include ambiguous client names, duplicate invoice numbers, missing line items, invalid amounts or dates and unsupported discounts. An invoice always stays together, even when a batch is full. When every invoice requires review there is no numbered invoice file.

### Xero

Start in **Contacts → All contacts → Import**, then **Sales → Invoices → Import**. Xero imports invoices as drafts. Dates default to MM/DD/YYYY for the US. The converter also supports DD/MM/YYYY for other regions. These files use decimal points, so adjust amounts for locales that require decimal commas. Treat unit prices as tax-exclusive. Fill in your own account codes and tax rate names, check currencies and compare totals before approving drafts. The converter leaves account, tax and inventory assignments blank and preserves supported percentage discounts. There are up to 1,000 contacts or 500 invoice lines per file.

See [Xero contact import](https://central.xero.com/0/article/Import-contacts-into-Xero), [US sales invoices](https://central.xero.com/0/article/Import-customer-invoices-US) and [global sales invoices](https://central.xero.com/0/article/Import-customer-invoices-GL).

### QuickBooks Online US

Use **Settings → Import data → Customers**, then **Invoices**. Intuit's US invoice importer is unavailable if sales tax is configured. This preset targets USD invoices and excludes detected tax, negative lines, discounts, drafts and unsupported statuses. Select MM/DD/YYYY and map the invoice number, customer, invoice date, due date and item amount. Check the product or service and the income account used for each line. When quantity times rate differs from the recorded amount, the CSV keeps the recorded amount and leaves the optional quantity and rate blank.

The exporter allows up to 100 invoices in one file, with at most 999 data rows plus headings. Customer batches also stay within 2 MB. Check for existing names across customers, vendors and employees.

See [Intuit's customer import instructions](https://quickbooks.intuit.com/learn-support/en-us/help-article/customer-list/import-customers-vendors-email-contacts-quickbooks/L12erg8Db_US_en_US), [contact field limits](https://quickbooks.intuit.com/learn-support/en-us/help-article/list-management/contact-fields-imported-excel/L0fwkOCms_US_en_US) and [invoice import requirements](https://quickbooks.intuit.com/learn-support/en-us/help-article/import-export-data-files/import-multiple-invoices/L7E9Xrd8l_US_en_US). Source mappings follow the FreshBooks [clients](https://www.freshbooks.com/api/clients) and [invoices](https://www.freshbooks.com/api/invoices) references.

## Testing

Run `node --test test/formats.test.js` with the project's version of Node. Tests use synthetic records and check file structure, money, line grouping, review exclusions and import limits. Validate a small batch against your own destination template before a live import.
