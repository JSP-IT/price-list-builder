First release of Price List Builder: create branded price lists for your products and services in the browser, preview them live and export professional PDF documents. There is no server, account or external service; your data stays in your own browser.

## Highlights

- **Price lists, categories and rows:** name, description, unit, price, VAT rate and starting prices, with a heading, introduction, validity period and terms for each list.
- **Drag-and-drop ordering** of categories and rows with the mouse, touch or keyboard, announced to screen readers.
- **VAT done right:** enter prices including or excluding VAT, show either or both, and configure your own VAT rates. Money is calculated in whole cents with one documented rounding rule.
- **Your brand:** company details and logo on every document, four built-in templates and your own templates with layout, fonts, colours, page size, logo position and columns.
- **Live preview** that shows exactly the pages of the PDF, including page breaks.
- **PDF export** in the browser with repeated table headers, page numbers and a contact footer.
- **CSV import and export:** imports show every skipped row with its line number before anything changes; exports open correctly in spreadsheet programs.
- **JSON backups** of all data, validated completely before restoring.
- **Finnish and English:** the interface in either language, and each price list printed in either language.
- **Desktop and mobile layouts**, with sample price lists to get started.

## Security

- No server, accounts, telemetry or external services; data is stored only in the browser's IndexedDB.
- Strict Content-Security-Policy in the Docker image and the example web server configuration; no raw HTML anywhere.
- Logos are checked from their own bytes (PNG and JPEG only, no SVG), CSV and backup files are validated field by field, and CSV exports are protected against formula injection.

## Getting started

- Docker: `docker compose up -d --build`, then open http://localhost:8080.
- Static hosting: download `price-list-builder-v0.1.0.zip`, verify it with `SHA256SUMS` and copy its contents to any web server. The included `nginx.conf` shows the recommended security headers.
- Choose **Load sample price lists** on the first start to see finished examples.

## Assets

- `price-list-builder-v0.1.0.zip` and `price-list-builder-v0.1.0.tar.gz`: the built static site with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives.
