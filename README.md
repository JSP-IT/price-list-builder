# Price List Builder

[![CI](https://github.com/JSP-IT/price-list-builder/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/price-list-builder/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/price-list-builder)](https://github.com/JSP-IT/price-list-builder/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Create **professional price lists** for your products and services in the browser. Organise rows into
**categories**, enter prices **including or excluding VAT** with your own **VAT rates**, add your **company details
and logo**, pick or design a **template**, and watch the **live preview** while you type. When it looks right,
**export a PDF** to send or print. Rows can be **imported from CSV**, lists exported to CSV, and everything backed
up as **JSON**. The interface is in **Finnish and English**, and each price list can be printed in either language.

There is **no server, no account and no external service**: the application is a static web page, and your data is
stored only in your own browser (IndexedDB).

![The price list editor with the live preview](docs/screenshots/editor.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the application](#using-the-application)
- [Prices, VAT and rounding](#prices-vat-and-rounding)
- [CSV import and export](#csv-import-and-export)
- [Backups and where data is stored](#backups-and-where-data-is-stored)
- [Sample price lists](#sample-price-lists)
- [Deployment](#deployment)
- [Development](#development)
- [Security](#security)
- [License](#license)

## Features

- **Multiple price lists**, each with a heading, introduction, validity period, terms and notes, currency (EUR,
  SEK, NOK, DKK, USD, GBP) and document language.
- **Categories and rows** with name, description, unit, price, VAT rate and an optional starting price (“from
  €45.00”).
- **Drag-and-drop ordering** of categories and rows with the mouse, touch or keyboard; screen readers announce
  every move.
- **VAT-exclusive and VAT-inclusive prices:** enter prices either way and show excluding VAT, including VAT or both
  side by side. The VAT rates are configurable (Finnish rates 25.5 %, 13.5 %, 10 % and 0 % to start with).
- **Exact money arithmetic** in whole cents with one documented rounding rule.
- **Company details and logo** (PNG or JPEG) on every document.
- **Reusable templates:** four built-in templates (Classic, Modern, Elegant, Compact) and your own copies with
  layout, font, text size, accent and text colours, page size (A4 or US Letter), logo position and size, striped
  rows, units, VAT column, descriptions and page numbers.
- **Live preview** that shows exactly the pages of the PDF, including line and page breaks.
- **PDF export** made entirely in the browser: repeated table headers on every page, categories that never start at
  the very bottom of a page, page numbers and a footer with your contact details.
- **CSV import** with a check before anything is imported: rows with errors are listed with their line numbers and
  skipped.
- **CSV export** for spreadsheets and **JSON backups** of all data.
- **Finnish and English** user interface; the document language is chosen separately for each price list.
- **Desktop and mobile layouts**, keyboard-operable and labelled for screen readers.

## Screenshots

| | |
|---|---|
| ![Price lists](docs/screenshots/price-lists.png) | ![Template editor](docs/screenshots/templates.png) |
| Price lists | Templates with a live preview |
| ![CSV import](docs/screenshots/csv-import.png) | ![Company details and logo](docs/screenshots/company.png) |
| CSV import shows skipped rows before importing | Company details and logo |
| ![Classic PDF page](docs/screenshots/pdf-classic.png) | ![Modern PDF page](docs/screenshots/pdf-modern.png) |
| A page of the PDF, Classic template | Modern template, prices excluding and including VAT |
| ![Editor in Finnish](docs/screenshots/editor-fi.png) | ![Settings](docs/screenshots/settings.png) |
| The editor in Finnish | VAT rates, backups and sample data |

On a phone the editor and the preview are two tabs:

<p>
  <img src="docs/screenshots/mobile-editor.png" alt="Editor on a phone" width="260">
  <img src="docs/screenshots/mobile-preview.png" alt="Preview on a phone" width="260">
</p>

## Quick start

**With Docker:**

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/price-list-builder:0.1
```

or, from a clone of this repository, `docker compose up -d --build`.

Open http://localhost:8080 (set `PORT=9000` to use another port).

**From a release:** download `price-list-builder-v0.1.1.zip` from the
[releases](https://github.com/JSP-IT/price-list-builder/releases), check it against `SHA256SUMS` and copy the
contents to any static web server (see [Deployment](#deployment)).

**From source** (Node.js 24 or later):

```bash
npm ci
npm run dev        # http://localhost:5173
```

The first time you open the application, choose **Load sample price lists** to see finished examples.

## Using the application

1. **Company:** enter your company name, address, contact details and business ID, and upload your logo. They
   appear on every price list.
2. **Price lists → New price list:** give the list a name, heading and validity period. Under **Prices and
   appearance**, choose the template, the document language, the currency, whether you type prices including or
   excluding VAT, and which prices the document shows.
3. **Categories and rows:** add a category, then its rows. Drag the grip handle (or focus it and use Space and the
   arrow keys) to reorder categories and rows. Below each price you see the other price, calculated with the row's
   VAT rate.
4. **Preview:** the preview on the right (the Preview tab on a phone) updates as you type.
5. **Export PDF:** the file is created in your browser and saved to your downloads.

**Templates:** built-in templates cannot be changed; choose **Copy and customise** to make your own version. Your
templates can be used by any price list and set as the default for new lists. Deleting a template moves the price
lists that used it to the default template.

**Characters in the PDF:** the PDF uses the standard PDF fonts (Helvetica, Times, Courier), which every PDF reader
has, so no fonts are embedded and the files stay small. They cover all Finnish, Swedish and other Western European
letters and the euro and pound signs. Other characters are shown as “?” in both the preview and the PDF, and the
editor lists them.

## Prices, VAT and rounding

- Amounts are stored as **whole cents** (integers); floating-point numbers are never used for money.
- A VAT rate is stored in hundredths of a percent, so 25.5 % is exactly 2550.
- You type a price either **including** or **excluding VAT** (a setting of the price list). The other price is
  calculated from the typed price with the row's VAT rate and **rounded once to whole cents, half away from zero**
  (0.5 cents rounds up). It is never calculated from another rounded value, so the figures stay the same however
  often the list is edited, exported or imported.
- Example: €52.00 including 25.5 % VAT is €41.43 excluding VAT (52.00 / 1.255 = 41.434…).
- Changing how prices are entered converts every entered price with its row's VAT rate. Because both directions
  are rounded, a price may change by at most one cent; the application asks before converting.
- A VAT rate that is used by a row cannot be changed or deleted, because that would silently change prices.
- Amounts can be typed as `12,50`, `12.50`, `1 234,50` or `1,234.50`. At most two decimals are accepted, so an
  ambiguous value such as `1,234` is refused instead of guessed.

## CSV import and export

**Import** rows into a price list (**Import CSV** in the editor), or create a new price list from a CSV file
(**New from CSV**). The first line must name the columns; the order does not matter, and English and Finnish names
are recognised:

| Column | Also accepted | Required |
|---|---|---|
| Name | Product, Nimi, Tuote | Yes |
| Price | Hinta (in the way the list enters prices) | One of the three price columns |
| Price excl. VAT | Hinta alv 0, Veroton hinta | |
| Price incl. VAT | Hinta sis. alv, Verollinen hinta | |
| Category | Kategoria | No; rows without one go to “Other” |
| Description | Kuvaus | No |
| Unit | Yksikkö | No |
| VAT | Alv, VAT %, Alv % | No; the default rate is used. Must match one of your VAT rates. |
| From price | Alkaen (yes, x, 1, kyllä) | No |

- The delimiter (comma, semicolon or tab) is detected from the header line. Quoted fields, line breaks inside
  quotes and a byte order mark are handled. Files that are not valid UTF-8 are read as Windows-1252, as older
  Excel versions save them.
- Rows go to the category with the same name, or to a new category. When the list already has rows, you choose to
  add the imported rows or replace all rows.
- Every row is checked: missing names and prices, invalid amounts (more than two decimals), unknown VAT rates and
  over-long texts are reported with the line number, and those rows are skipped. Nothing is imported until you
  confirm.
- Limits: 2 MB per file, 5,000 rows and 200 categories per price list.

**Export** writes all rows with both prices: in Finnish with semicolons and decimal commas, in English with commas
and decimal points, as UTF-8 with a byte order mark so that spreadsheet programs open it correctly. Cells that a
spreadsheet would run as a formula get a leading apostrophe. An exported file imports back unchanged.

## Backups and where data is stored

All data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent anywhere. Clearing the
browser's site data for the page deletes it, and another browser or device does not see it.

- **Settings → Export backup (JSON)** saves all price lists, your templates, company details, logo and settings in
  one file. Export one regularly and keep it somewhere safe.
- **Settings → Restore from backup** replaces all data in this browser with a backup. The file is validated
  completely first (types, lengths, colours, dates, VAT references and the logo image); a damaged file is refused
  and nothing changes.
- A backup is also the way to move your data to another browser or computer.

## Sample price lists

The [samples](samples) folder contains files made with the sample data (**Load sample price lists**):

- [cleaning-services-en.pdf](samples/cleaning-services-en.pdf), [property-maintenance-en.pdf](samples/property-maintenance-en.pdf)
  and [siivouspalvelut-fi.pdf](samples/siivouspalvelut-fi.pdf): exported PDFs (Classic and Modern templates).
- [cleaning-services-en.csv](samples/cleaning-services-en.csv) and [siivouspalvelut-fi.csv](samples/siivouspalvelut-fi.csv):
  CSV exports that you can import back or use as a starting point for your own file.
- [sample-backup.json](samples/sample-backup.json): a backup with the three English sample price lists, a customised template, a sample
  company and logo.

The sample company, names and contact details are invented.

## Deployment

The application is a static site: `npm run build` (or a release archive) produces `index.html`, an `assets`
folder and `favicon.svg`. It uses relative paths and hash-based addresses (`#/lists/…`), so it works from any
folder or subpath and needs no rewrite rules. Serve it over **HTTPS**; browsers keep IndexedDB data per origin
(scheme, host and port), so keep the same address once people use it.

**Docker** (unprivileged nginx with security headers, see [nginx.conf](nginx.conf)):

```bash
docker compose up -d --build            # http://localhost:8080
docker build -t price-list-builder . && docker run -d -p 8080:8080 --read-only --tmpfs /tmp price-list-builder
```

**nginx:** copy the files to the web root and use the headers from [nginx.conf](nginx.conf), in particular the
Content-Security-Policy:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
```

**Caddy:**

```caddyfile
prices.example.com {
    root * /srv/price-list-builder
    file_server
    header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    header X-Content-Type-Options nosniff
    header Referrer-Policy no-referrer
}
```

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers still
work, without the extra protection of the Content-Security-Policy header.

**Offline use on one computer:** run `npx vite preview` after `npm run build`, or any local static file server.
Opening `index.html` directly from the file system does not work, because browsers do not load JavaScript modules
from `file://` addresses.

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload
npm run lint         # ESLint
npm run typecheck    # TypeScript
npm test             # Vitest: money, VAT, CSV, storage, backups, logo validation, layout, PDF and UI tests
npm run build        # static site in dist/
npm run licenses     # licence check of production dependencies
```

Project layout:

| Path | Contents |
|---|---|
| `src/domain` | Data model, money and VAT arithmetic, defaults and sample data |
| `src/io` | CSV import and export, JSON backups, logo validation, file helpers |
| `src/storage` | IndexedDB database and the application state |
| `src/document` | Document layout, fonts and PDF rendering |
| `src/components`, `src/pages` | React user interface |
| `src/i18n` | Finnish and English texts |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |

## Security

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).
