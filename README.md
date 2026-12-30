# Price List Builder

[![CI](https://github.com/JSP-IT/price-list-builder/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/price-list-builder/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/price-list-builder)](https://github.com/JSP-IT/price-list-builder/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite](https://img.shields.io/badge/Vite-8-646cff)
![Fastify 5](https://img.shields.io/badge/Fastify-5-000000)

> **Part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite)**: JSP-IT business apps as one self-hosted suite, with single sign-on, a shared dashboard and one Docker Compose setup. Price List Builder also works on its own, as described below.

Create **professional price lists** for your products and services in the browser. Organise rows into
**categories**, enter prices **including or excluding VAT** with your own **VAT rates**, add your **company details
and logo**, pick or design a **template**, and watch the **live preview** while you type. When it looks right,
**export a PDF** to send or print. Rows can be **imported from CSV**, lists exported to CSV, and everything backed
up as **JSON**. The interface is in **Finnish and English**, and each price list can be printed in either language.
In Finnish the app is called *Hinnastotyökalu*.

It works on its own, without a server, an account or any other application: the price lists stay in your own
browser, and after the first visit the page works **offline** too. An organisation can also share them on its own
server with single sign-on. See [Operating Modes and Deployment Options](#operating-modes-and-deployment-options).

![The price list editor with the live preview](docs/screenshots/editor.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the application](#using-the-application)
- [Operating Modes and Deployment Options](#operating-modes-and-deployment-options)
- [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications)
- [Prices, VAT and rounding](#prices-vat-and-rounding)
- [CSV import and export](#csv-import-and-export)
- [PDF price lists from the command line](#pdf-price-lists-from-the-command-line)
- [Backups and where data is stored](#backups-and-where-data-is-stored)
- [Sample price lists](#sample-price-lists)
- [Server mode](#server-mode)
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
- **Light and dark theme** that follows the device's setting; the price list document always keeps its own colours.
- **Command-line tool** (from version 0.8.0) that makes the same PDF from a backup and a CSV file of new prices, for example
  in a monthly scheduled job.
- **Optional server mode:** single sign-on, shared data for the whole organisation, roles, conflict detection when
  two people change the same price list, numbers and the day's activity for the Business Suite dashboard,
  a catalog of the priced rows for the suite's other apps (Quotation Calculator adds them to quotations and tells
  when a price has changed since),
  removable example data for trying the suite, the suite's export and import for moving the data to another
  installation, and the suite's notification bell and administrators' messages in the header.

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
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/price-list-builder:0.7
```

or, from a clone of this repository, `docker compose up -d --build`.

Open http://localhost:8080 (set `PORT=9000` to use another port). Without any settings the container runs in local
mode; for shared data with single sign-on see [Server mode](#server-mode).

**From a release:** download `price-list-builder-v0.8.0.zip` from the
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

## Operating Modes and Deployment Options

Price List Builder works alone: it needs no other JSP-IT application and no settings. The default is **local mode**,
where everything stays in your own browser; the server that serves the page only gives out files.

| Mode | Support | In this app |
|---|---|---|
| Standalone | Supported | The default. Every function of the price lists works without the suite or any other application. |
| Server | Supported | Optional. `OIDC_ISSUER` turns it on: one shared set of price lists on your server, with single sign-on and roles. See [Server mode](#server-mode). |
| Local | Supported | The default. The data is in the browser of one device, and the page connects only to the address it came from. |
| Offline | Supported **from version 0.9.0** | In local mode after the first visit: the browser keeps a copy of the app, so it also opens without a network. Needs HTTPS or `localhost`. See [Offline use](#offline-use). Server mode does not work offline. |
| Isolated | Partially supported **from version 0.8.0** | Local mode makes no outbound connections, and `ISOLATED_MODE=true` makes sure that a container stays that way. The shared server mode needs single sign-on, so it cannot be isolated. |
| Headless | Supported **from version 0.8.0** | A command-line tool makes the PDF from a backup and a CSV file. See [PDF price lists from the command line](#pdf-price-lists-from-the-command-line). |
| Suite-integrated | Supported | Optional, in server mode as a part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite). See [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications). |

| | Local mode | Server mode |
|---|---|---|
| Needs a server | Any static web server, or the container | The container and an OpenID Connect provider |
| Internet | Not needed | Not needed when the provider is in your own network |
| Local network | Only for the first visit and new versions | Yes, all the time |
| Sign-in | None | Single sign-on only |
| Where the data is | The browser's IndexedDB on this device | SQLite in the `/data` volume of your server |
| Data this app owns | Price lists, templates, the company details and logo printed on them, VAT rates | The same, shared by the organisation |
| Synchronization | None: every browser has its own data | None between devices or apps; everyone works on the same data, and a save based on an old version is refused |
| Backup and restore | [A JSON file](#backups-and-where-data-is-stored) that you save yourself | [The same file, or the database](#backups-and-import-in-server-mode) |

### When something is not available

| Not available | What happens |
|---|---|
| Internet | Nothing changes, as long as your own web server and, in server mode, the sign-in provider can be reached. |
| The network or the web server, local mode | After the first visit everything works, also after closing and reopening the page: see [Offline use](#offline-use). |
| The app's server, server mode | A change that could not be saved stays visible, and the page tries again. Do not close the page before it is saved. A page opened then says that the server cannot be reached; it never shows empty local price lists instead. |
| The sign-in provider, server mode | Nobody new can sign in. Those who are signed in go on until their session ends. |
| The suite's dashboard | The notification bell and the administrators' messages are missing. Everything else works. |

### Examples

**One person, nothing leaves the computer.** Start the container and open http://localhost:8080. No settings, no
account:

```bash
docker run -d -p 127.0.0.1:8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/price-list-builder:0.7
```

**A company that wants to be sure that the app connects nowhere** (from version 0.8.0). The page opens on the local
network, everyone has their own price lists in their own browser, and the server refuses to start if somebody later
adds single sign-on to it:

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp -e ISOLATED_MODE=true ghcr.io/jsp-it/price-list-builder:0.8
```

**An office where several people keep the same price lists.** Use the suite, which sets everything, or run the app
with your own sign-in provider: see [Running it](#running-it).

**Limitations:** local mode does not move data between browsers or devices by itself; use a backup file. Server mode
has no passwords of its own. `ISOLATED_MODE=true` together with `OIDC_ISSUER` stops the start with an explanation,
because sign-in needs a connection to the provider. It limits only the app's own server: use the firewall or an
internal container network to limit everything else on the machine. How the modes work in the whole suite:
[Operating modes](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/operating-modes.md).

## Integrations with other JSP-IT applications

Every integration is optional and needs server mode. In local mode there are none, and files are the way to move
data.

| Application | Integration | Data exchanged | Requirements |
|---|---|---|---|
| [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator) | Price list rows for quotations | **Out:** name, description, unit, price, currency, VAT rate and a link to the price list. Nothing comes back. | Both in the same suite; `SUITE_CATALOG_URL` in Quotation Calculator, nothing here |
| [Business Suite](https://github.com/JSP-IT/jsp-business-suite) dashboard | Numbers and the day's changes | **Out:** the number of price lists, of those changed lately and of those without rows, and who created or changed a list today | Single sign-on of the suite |
| Business Suite dashboard | Notification bell and administrators' messages | **In:** the person's number of unread notifications, the messages and the person's language. **Out:** that a message was dismissed, and the language the person chose here | `SUITE_URL` |
| Business Suite dashboard | Example data, and moving to another installation | **Out:** all shared data, when an administrator exports it. **In:** the same data, or the example data | The `admin` role |
| Any program | Files | **Out:** PDF, CSV and JSON backup. **In:** CSV rows and JSON backup | None; works also in local mode |

- **Quotation Calculator:** a cleaning company raises the price of window cleaning in its price list. In Quotation
  Calculator the salesperson chooses **Add from price list**, finds "window" and gets the row with the new price,
  unit and VAT rate. A quotation made earlier keeps its price, and Quotation Calculator tells that the price list has
  changed since.
- **Dashboard:** the manager sees on the front page that two price lists have no rows yet, and opens them from there.
- **Files:** the wholesaler sends new prices in a spreadsheet; save it as CSV and [import it](#csv-import-and-export).

**Configuration.** The suite sets everything. Outside it, set `OIDC_ISSUER`, `PUBLIC_URL` and the client secret, and
`SUITE_URL` for the bell: see [Settings](#settings).

**Sign-in and roles.** Another app always asks with the signed-in person's own access token, so the person needs a
role in Price List Builder too: any role reads the rows and the numbers, `admin` is needed for example data, export
and import. There are no shared passwords or service accounts between the apps.

**Who owns the data.** Price List Builder owns the price lists. Quotation Calculator copies a row into the quotation,
which it owns; nothing it does changes a price list, and nothing is synchronized in the other direction.

**When the other side is away.** Price List Builder calls no other app than the dashboard, so its own work goes on;
without the dashboard only the bell and the messages are missing. If Price List Builder is away or in local mode,
Quotation Calculator cannot offer the rows, and they are typed by hand. With `ISOLATED_MODE=true` the app runs in
local mode, so there are no integrations at all.

**Limitations:** the price lists' validity period is text on the document, so Price List Builder has nothing to show
in the suite's calendars. It has no notifications of its own. The technical details are in
[Business Suite dashboard](#business-suite-dashboard) and
[Catalog for other apps](#catalog-for-other-apps), and how the suite's apps are connected in
[App connections](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/app-connections.md).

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

## PDF price lists from the command line

From version 0.8.0 a command-line tool makes the PDF without opening the app. It is meant for work that repeats: for
example, prices change every month in a spreadsheet, and a scheduled job makes the new price list. The tool reads a
backup of the app and, if you give one, a CSV file. It uses the app's own CSV import, layout and PDF code, so the
document is the same as from **Import CSV** and **Export PDF** in the app. It makes no network connections and
changes neither file.

1. In the app, make the price list ready once and choose **Settings → Export backup (JSON)**. The backup holds the
   company details, the logo, the template and the VAT rates.
2. Download `price-list-pdf-v….zip` from the [releases](https://github.com/JSP-IT/price-list-builder/releases) and
   unpack it. The tool is one file and needs only Node.js 24 or later.
3. Make the PDF, here with the new prices of February:

```bash
node price-list-pdf.mjs --backup price-lists-backup-2027-01-04.json --show-lists

node price-list-pdf.mjs --backup price-lists-backup-2027-01-04.json --list "Cleaning services 2027" \
  --csv prices-2027-02.csv --valid-from 2027-02-01 --valid-until 2027-02-28 --output cleaning-services.pdf
```

The container image has the same tool, so Docker is enough:

```bash
docker run --rm --network none --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work ghcr.io/jsp-it/price-list-builder:0.8 \
  node /app/cli/price-list-pdf.mjs --backup backup.json --list "Cleaning services 2027" --csv prices.csv --output prices.pdf
```

- **The CSV file** has the same columns as in [CSV import and export](#csv-import-and-export). Its rows replace all
  rows of the price list; `--add-rows` adds them to the earlier rows instead. Give the category column too, or the
  rows go to "Other".
- **Errors in the CSV file** stop the work, and each one is told with its line number, so that a scheduled job never
  sends out a price list with missing rows. `--skip-errors` leaves those rows out, as the app does after you have
  confirmed the import. An earlier PDF stays as it was when a run fails.
- **Exit codes:** 0 the PDF was made, 1 a file cannot be used, 2 the command was wrong. The reason is on standard error.
- **Languages:** `--lang fi` or `--lang en` chooses the language of the messages. The language of the document is a
  setting of the price list.
- `--help` shows all options and examples.

The tool does not write the new prices back to the app. To keep them there, import the same CSV file in the app.

## Backups and where data is stored

**In local mode** all data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent
anywhere. Clearing the browser's site data for the page deletes it, and another browser or device does not see it.

- **Settings → Export backup (JSON)** saves all price lists, your templates, company details, logo and settings in
  one file. Export one regularly and keep it somewhere safe.
- **Settings → Restore from backup** replaces all data in this browser with a backup. The file is validated
  completely first (types, lengths, colours, dates, VAT references and the logo image); a damaged file is refused
  and nothing changes.
- A backup is also the way to move your data to another browser or computer, or into server mode.

**In server mode** the data is stored on the server and shared by the organisation (see
[Server mode](#server-mode)). Everyone who may sign in can export the same JSON backup of the shared data;
administrators can import one, which replaces the shared data for everyone.

### Offline use

From version 0.9.0, **local mode** works without a network connection after the first visit. The browser keeps a copy of
the application's files (a service worker, `sw.js`), so the page opens also when the network or the web server is away
and after the browser has been closed. The price lists can be viewed and changed, and PDF and CSV files and backups are made as usual.

- **What it needs:** one visit with a connection, over **HTTPS** or on `localhost`. Browsers allow no offline copy on
  other plain `http://` addresses; there an open page goes on working, but it cannot be opened again without the server.
- **New versions** come by themselves when the page is opened with a connection. An open page is never changed or
  reloaded in the middle of work, and a version that did not arrive as a whole is not taken into use. Your price lists
  and settings are not touched.
- **What is stored:** only the application's own files. The price lists are in IndexedDB as before, and clearing the site's data
  in the browser deletes both, so export a backup regularly.
- **Server mode does not work offline.** Nothing shared is stored in the browser: without the server the page says that
  the server cannot be reached, and never shows the shared price lists or empty local price lists instead.

## Sample price lists

The [samples](samples) folder contains files made with the sample data (**Load sample price lists**):

- [cleaning-services-en.pdf](samples/cleaning-services-en.pdf), [property-maintenance-en.pdf](samples/property-maintenance-en.pdf)
  and [siivouspalvelut-fi.pdf](samples/siivouspalvelut-fi.pdf): exported PDFs (Classic and Modern templates).
- [cleaning-services-en.csv](samples/cleaning-services-en.csv) and [siivouspalvelut-fi.csv](samples/siivouspalvelut-fi.csv):
  CSV exports that you can import back or use as a starting point for your own file.
- [sample-backup.json](samples/sample-backup.json): a backup with the three English sample price lists, a customised template, a sample
  company and logo.

The sample company, names and contact details are invented.

## Server mode

In server mode the application works like the other server apps of
[Business Suite](https://github.com/JSP-IT/jsp-business-suite): people sign in with the organisation's single
sign-on, and the price lists, templates, company details, logo and business settings are stored on the server in
SQLite and shared by everyone who may use the app. The container image does both: without `OIDC_ISSUER` it runs in
local mode, with `OIDC_ISSUER` it runs in server mode.

The web page asks the server `GET /api/config` when it starts. A server in server mode answers
`{"mode":"server"}`; anything else means local mode. On a static web host the build's own file `api/config` answers
`{"mode":"local"}`, and a 404, a network error or a page that is not JSON also mean local mode. The release archives
therefore keep working on any static host.

### Running it

In Business Suite this is set up for you: the suite registers the app at its Keycloak and passes the settings.
To run it yourself, register the app at your OpenID Connect provider (Keycloak, Microsoft Entra ID or any standard
provider) as a confidential client with:

- redirect URI `PUBLIC_URL/auth/oidc/callback` and post-logout redirect URI `PUBLIC_URL/`;
- PKCE (`S256`) and the scopes `openid profile email`;
- the person's roles for the client in the claim `resource_access.<client id>.roles` (Keycloak's client roles):
  `viewer`, `editor` or `admin`;
- for signing out everywhere at once, the back-channel logout URL `<address>/auth/oidc/backchannel-logout` with the
  session id included (in Keycloak, **Backchannel logout session required**), where `<address>` is one at which the
  provider reaches this app: `PUBLIC_URL`, or an internal address such as `http://pricelists:8080`.

Then run the image with the settings and a volume for the database, behind a reverse proxy that serves HTTPS:

```yaml
services:
  price-list-builder:
    image: ghcr.io/jsp-it/price-list-builder:0.7
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    environment:
      PUBLIC_URL: https://prices.example.com
      OIDC_ISSUER: https://auth.example.com/realms/example
      OIDC_CLIENT_ID: price-list-builder
      OIDC_CLIENT_SECRET_FILE: /run/secrets/oidc_client_secret
      OIDC_PROVIDER_NAME: Example SSO
      SUITE_URL: https://suite.example.com
      TZ: Europe/Helsinki
    secrets:
      - oidc_client_secret
    volumes:
      - price-list-builder-data:/data

secrets:
  oidc_client_secret:
    file: ./oidc_client_secret.txt

volumes:
  price-list-builder-data:
```

The server refuses to start, with a message that names every problem, when server mode is switched on without a
working configuration (for example without `PUBLIC_URL` or the client secret).

### Settings

All settings are environment variables. None is needed in local mode.

| Variable | Default | Description |
|---|---|---|
| `OIDC_ISSUER` | – | The single sign-on provider, for example `https://auth.example.com/realms/example`. Switches server mode on. |
| `ISOLATED_MODE` | `false` | **From version 0.8.0.** `true` makes sure that the server makes no outbound connections: it serves local mode, and with `OIDC_ISSUER` it refuses to start and tells why. Any other value than `true` or `false` stops the start too. |
| `PUBLIC_URL` | – | The app's public address, for example `https://prices.example.com`. Required in server mode: the sign-in redirect addresses and the links of the suite summary, feed and catalog are built from it. |
| `OIDC_CLIENT_ID` | `price-list-builder` | The app's client id at the provider. |
| `OIDC_CLIENT_SECRET` | – | The client secret. Required in server mode, or `OIDC_CLIENT_SECRET_FILE`, a file that holds it. |
| `OIDC_PROVIDER_NAME` | – | Name on the sign-in button, for example `Business Suite`. |
| `SUITE_URL` | – | Address of the Business Suite dashboard, linked from the app's header. With single sign-on it also switches on the suite's notification bell and messages. See [Notifications and messages in the suite](#notifications-and-messages-in-the-suite). |
| `SUITE_INTERNAL_URL` | `SUITE_URL` | The dashboard's address as the app's server reaches it, for example inside the suite's network. Used only with `SUITE_URL`. |
| `DATABASE_PATH` | `/data/price-list-builder.db` | The SQLite database, created on first start. Not used in local mode. |
| `COOKIE_SECURE` | `true` in the image | Mark the session cookie `Secure`. Set to `false` only when people use the app over plain HTTP on another address than `localhost`. |
| `SESSION_IDLE_MINUTES` | `480` | Sign out after this much inactivity. |
| `SESSION_MAX_HOURS` | `168` | Maximum session length. |
| `TZ` | `UTC` in the image | Time zone of the server; decides what "today" is for the suite feed, agenda and demo data when the suite does not say. |
| `HOST` | `0.0.0.0` in the image | Address to listen on. |
| `PORT` | `8080` | Port. |
| `LOG_LEVEL` | `info` in the image | `fatal`, `error`, `warn`, `info`, `debug`. |

### Signing in and roles

There is no sign-in form and no password: in server mode people come only through single sign-on. The app goes
straight to the provider and back to the page the person wanted, so a person already signed in there gets in
without a click. After signing out (which also ends the session at the provider) the app shows "You have signed
out." with a sign-in button instead, and so it does for a minute after it last went to the provider, so that a
browser that does not keep the app's cookies cannot loop.

Signing out of the suite, or of another app of it, ends this app's session too, when the provider is set up to tell
the app (see the client settings above); an open page then asks to sign in again at its next request. Only the browser
that signed out is signed out, unless an administrator ends all of the person's sessions at the provider.

At each sign-in the app finds the person by the provider's subject, or links the person with the same email address
if the provider has verified it, or adds the person. The name, email address and role come from the provider at
every sign-in. With several roles the most privileged one counts.

| Role | May |
|---|---|
| `viewer` | See all price lists, templates and company details, preview and export PDFs and CSV files, and export a backup. The app is read only, with the note "You can view; ask your administrator for edit rights." |
| `editor` | Also create, change, copy and delete price lists and own templates, import CSV files and load the sample price lists. |
| `admin` | Also change the company details and logo, the shared settings (VAT rates, default VAT rate, currency and template for new price lists), import a backup that replaces the shared data, and delete all data. |

A person without any of the three roles gets a "no access" page. The server checks the role on every request; the
web page only hides or disables what the role may not do. The interface language is personal and kept in each
person's browser; with `SUITE_URL` it is the one the person has chosen in Business Suite, and choosing another in
the app changes it in the whole suite.

When two people change the same price list at the same time, the second save is refused, and that person's page
shows the latest version with the note "Someone else changed this; showing the latest version." The page also
reloads the shared data when it becomes visible again. When saving fails (the server cannot be reached, or the
session has ended), the change stays visible with an explanation, and the app tries again or offers to sign in again.

### Backups and import in server mode

- **Settings → Export backup (JSON)**, for everyone, downloads the shared data in the same format as a local-mode
  backup (`GET /api/backup`).
- **Settings → Import a backup (replaces the shared data)**, for administrators, validates the file completely and
  then replaces all shared data in one transaction (`POST /api/backup`). A backup exported in local mode moves your
  price lists to the server this way.
- The whole state is the SQLite database in the `/data` volume. For a copy of the file while the app runs, use
  SQLite's online backup, for example
  `docker compose exec price-list-builder node -e "new (require('node:sqlite').DatabaseSync)('/data/price-list-builder.db').exec(\"VACUUM INTO '/data/backup.db'\")"`.
  To restore, stop the app and replace the database file (remove the `-wal` and `-shm` files next to it).

### Business Suite dashboard

- `GET /api/suite/summary` gives the dashboard the number of price lists, the number changed in the last 30 days
  and the number without any rows (a warning when there are some), each linking to the price lists.
- `GET /api/suite/feed?date=YYYY-MM-DD&tz=<IANA zone>` gives the dashboard's "Today" feed the price lists created
  or changed during the day (up to now), with who did it, each linking to the price list. Without `date` and `tz`
  the day is today in the server's time zone. `mine` is `true` for what the person did themselves, which the
  dashboard's **Only my tasks** shows.
- `GET /api/suite/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<IANA zone>` gives the suite's calendars the dated things
  of up to 92 days, as the feed's agenda items. Price lists have no due dates (the validity period is text on the
  document), so the answer is always
  `{"contract": 1, "app": "price-list-builder", "from": ..., "to": ..., "items": []}`. `from` and `to` are
  required; a missing or invalid value, `to` before `from` or more than 92 days answers 400. The dashboard's `scope=all`
  adds nothing.
- `GET /api/suite/catalog?q=<text>&limit=<n>` gives the suite's other apps the priced rows of the price lists, for
  example for Quotation Calculator's "Add from price list", and `?ids=<id>,<id>` looks up rows by id. See
  [Catalog for other apps](#catalog-for-other-apps).
- `GET`, `POST` and `DELETE /api/suite/demo` show, add and remove the suite's example data. `GET` needs a role in
  the app, `POST` and `DELETE` the `admin` role. All three answer
  `{"contract": 1, "app": "price-list-builder", "demo": {"present": true, "items": 21}}` with the number of demo
  records stored.
- `GET /api/suite/export`, `GET /api/suite/import` and `POST /api/suite/import` move all the data to another suite
  installation; administrators only. See [Moving to another suite installation](#moving-to-another-suite-installation).

All of them accept only the provider's signed access tokens whose audience includes the app's client, and need a
role in the app; the person is linked like at sign-in. See the suite's
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md).

### Notifications and messages in the suite

With `SUITE_URL` and single sign-on, the header starts with a link back to the suite dashboard and has a **bell**. It links
to the dashboard's notification panel and shows the number of the person's unread notifications from all the apps
of the suite (`99+` above 99); screen readers hear it as "Notifications, 3 unread". When the number grows while the
page is open, a polite announcement says so. The suite administrators' **messages** (a service break, a new
practice) appear as banners under the header, as "Notice" or "Warning" with an optional "Read more" link and a
**Dismiss** button; a dismissed message goes away in every app of the suite.

How it works: after the page has appeared, the browser asks the app's own server (`GET /api/suite-bar`, with the
session cookie and the page's language; at most 3 seconds), and again every five minutes while the tab is visible.
The server asks the dashboard's `GET /api/suite-bar` with the signed-in person's own access token at
`SUITE_INTERNAL_URL` (the dashboard's address inside the suite's network, default `SUITE_URL`). Each call has 3
seconds, and redirects are not followed. The answer is checked as untrusted input (contract version 1, a
non-negative count, at most 10 messages with an id, `info` or `warning`, 1 to 500 characters of text and an
`http`/`https` link or none; the panel's address only under `SUITE_URL`) and kept for a minute per session.
`POST /api/suite-bar/messages/{id}/dismiss` (with the session cookie and the `X-Requested-With` header) forwards a
dismissal to the dashboard and always answers 204.

The suite has one **language** for a person. The dashboard's links to `/auth/oidc/login` have `lang=fi` or `lang=en` beside
`next`: the app sends it to the sign-in service as `ui_locales`, and the first page is already in it. The bar's answer
has the language too, and an open page changes to it in place. When the person changes the language in the app,
`PUT /api/suite-bar/language` tells it to the dashboard with the person's own token; if that fails, the app still
changes. The language is only ever saved in the person's own browser, never in the shared data.

The provider's access and refresh tokens are kept only on the server, and only when `SUITE_URL` is set: encrypted
(AES-256-GCM with a key derived from the client secret) in the session's row of the database. They never reach the
browser. An access token that expires within 30 seconds is refreshed first, one refresh per session at a time; a
refused refresh drops the tokens, and the tokens are deleted with the session at sign-out.

When there is no bar (no `SUITE_URL`, a session without tokens, a refused refresh, or the dashboard refused, was
too slow or answered something else), `GET /api/suite-bar` answers 204: no bell and no banners, and the link back
to the suite stays as it is. The person is never asked to sign in for the bar. The routes are rate limited per
client address.

The app has no notifications of its own for the suite's bell: the price lists are shared by the whole organisation
and have no owner or assignee, and their validity period is text on the document rather than a due date, so nothing
in the app is addressed to one person. `GET /api/suite/notifications` answers 404, which the dashboard reads as "no
notifications".

#### Catalog for other apps

Other apps of the suite call `GET /api/suite/catalog` from their server, with the signed-in person's own access
token, to offer the rows of the price lists as products: Quotation Calculator adds a chosen row to a quotation with
its name, unit, price and VAT rate. Price List Builder only answers; it calls no other app and needs no setting for
this. Any role (`viewer`, `editor`, `admin`) may ask, and as every role sees every price list in the app, everyone
gets the same items.

- `q` (optional, at most 100 characters): only rows whose name or description contains the text, ignoring case
  and the spaces around it. Price lists have no product codes. Empty or missing: all rows.
- `limit` (optional, a whole number 1–50, default 20): the most items in the answer.
- `ids` (optional, 1–50 item ids separated by commas): only the items with these ids, to look up items taken
  earlier by id. Quotation Calculator does this to tell when the price of a row added from a price list has changed
  since. An id that no longer exists (the row or the list was removed, or the row lost its name) is simply missing
  from the answer. With `ids`, `limit` is 50 unless given, and `q` still applies.
- Anything else in `q`, `limit` or `ids` (too long, `0`, `51`, `1.5`, `abc`, an empty `limit` or `ids`, an id that
  is not an item id, more than 50 ids, a repeated parameter) answers 400 with `"error": "validation"`.
- The items are sorted by the price list's name (alphabetically, in the language of `Accept-Language`, then by the
  list's id) and then by the row's place in the list: the categories in order, the rows of each in order. The
  example data of the suite is included like any other price list.

```json
{
  "contract": 1,
  "app": "price-list-builder",
  "items": [
    {
      "id": "3f0c2a9e-8d1b-4c7e-9a51-6b2f0d4e7c18:b81d5e40-2f6a-4c93-8e07-1a9c3d5f6e2b",
      "list": { "id": "3f0c2a9e-8d1b-4c7e-9a51-6b2f0d4e7c18", "name": "Office cleaning for businesses" },
      "name": "Office cleaning, under 200 m²",
      "description": "",
      "unit": "month",
      "price": "390.00",
      "currency": "EUR",
      "vatRate": "25.5",
      "vatIncluded": false,
      "url": "https://prices.example.com/#/lists/3f0c2a9e-8d1b-4c7e-9a51-6b2f0d4e7c18"
    }
  ]
}
```

How a price list maps to the items:

| Item | From the price list |
|---|---|
| (which rows) | Every row of every category. Categories are the headings of the document and the introduction and terms are text, so they are never items. A row without a name (added but not filled in) is left out; a row with a name is an item even when its price is 0. |
| `id` | `<price list id>:<row id>`, which stays the same when the list or the row is edited or moved. If that would be longer than 80 characters (only possible with long ids from an imported backup), `item-` and 40 characters of its SHA-256 hash. |
| `list` | The price list's id and its name in the list of price lists; a list without a name is named by its heading, or "(no name)" ("(nimetön)" in Finnish). |
| `name`, `description`, `unit` | The row's own fields with the spaces around them removed; `description` and `unit` may be `""`. At most 200, 2000 and 30 characters, as in the app. |
| `price` | The price typed in the row, in the list's currency, as a decimal string with a dot and two decimals (`"42.50"`, `"0.00"`). It is the exact stored price, never a calculated one: the list decides whether prices are typed including or excluding VAT. A starting price ("from €45.00") is the price without the "from". |
| `vatIncluded` | `true` when the list's prices are typed including VAT ("I enter prices: including VAT" in the list's settings), `false` when excluding. Whether the document shows net, gross or both prices does not matter. |
| `vatRate` | The row's own VAT rate (one of the organisation's VAT rates in the settings) in percent, with a dot and no trailing zeros: `"25.5"`, `"14"`, `"0"`. Every row has a rate, so it is `null` only if a rate could not be found. |
| `currency` | The price list's currency: `EUR`, `SEK`, `NOK`, `DKK`, `USD` or `GBP`. Different lists may have different currencies. |
| `url` | The price list in the app, built from `PUBLIC_URL`: `<PUBLIC_URL>/#/lists/<price list id>`. |

#### Demo data

`POST /api/suite/demo?tz=<IANA zone>` (the time zone is optional, the server's own by default) fills the app with
the price lists of an example cleaning and property services company, in the language of `Accept-Language`
(Finnish or English): 13 price lists with categories and rows (including the web page's three sample lists and one
draft without rows), three own templates, and three example people (Maija Virtanen, Juha Nieminen and Anna
Mäkinen) who made and changed them over the past year. The administrator who adds the data made or changed some of
the lists, and some were created or changed earlier today, so the dashboard's numbers and "Today" feed have
something to show. Company details that are still empty are filled in as "Esimerkki Oy" or "Example Ltd", and
settings that are still the defaults get one of the demo templates as the default template. Adding it again
replaces the earlier example data.

- Every record the demo adds is **marked as demo data in the database** (a `demo` column); nothing is guessed from
  the content, and real price lists, templates, settings and company details are never changed by adding it.
- The example people have email addresses under the reserved `.invalid` domain, no single sign-on subject and are
  deactivated: nobody can sign in as them, and single sign-on never links a person to them.
- `DELETE /api/suite/demo` removes the demo price lists, templates and people and nothing else. A real price list
  that uses a demo template switches to the default template, as when a template is deleted in the app. Company
  details and settings that the demo filled in get their earlier, empty or default state back, unless someone has
  changed them since; then they are kept as the organisation's own (only a demo default template is reset).
- A demo price list that someone has edited is still demo data and is removed with the rest.

The web page's own **Load sample price lists** button is unchanged: its lists are ordinary price lists.

#### Moving to another suite installation

Business Suite moves all its apps' data from one installation to another (for example from a hosted suite to
the organisation's own server) with one export and one import, which the suite's dashboard runs for every app.
Price List Builder takes part with all its shared data and its users; see the
[suite's README](https://github.com/JSP-IT/jsp-business-suite#readme). In local mode there is nothing on the server
to move: use a backup file instead.

- `GET /api/suite/export` (admin) gives the export document: the shared settings, the company details with the
  logo, the own templates and the price lists, without demo data and without anything about sign-in (no subjects,
  roles or sessions). Settings and company details that the demo filled in are exported as they were before it,
  and a price list that uses a demo template gets the template removing the demo would give it.
- `GET /api/suite/import` (admin) tells whether the app can take an import: `empty` is true when it has no own
  templates or price lists (the settings, the company details, users and demo data do not count), `blocking`
  counts what it has, `demo` tells whether demo data is there and `importedFrom` is the id of the export imported
  last.
- `POST /api/suite/import` (admin) with `{"contract": 1, "exportId": "<uuid>", "document": {...}, "urlRewrites": [...]}`
  (up to 64 MB) imports a document into an empty app in one transaction: it refuses an app that is not empty (409
  `not_empty` with the counts), an unknown format or a newer version (400 `unsupported_format`) and any invalid
  value or broken reference (400 `invalid_document` with the place in `detail`) before anything is written. It
  removes the demo data as `DELETE /api/suite/demo` does, replaces the settings and the company details, and stores
  every template and price list with its own id, so the links to them (and the catalog items' ids) keep working.
  The app stores no addresses of other apps, so `urlRewrites` changes nothing here. It sends nothing to anyone.
- **People** are matched by email address, without regard to case: the administrator who runs the import, and
  anyone who has already signed in, keep their user. Everyone else gets a user with that email address and name,
  deactivated if they were, with the lowest role (viewer) and no sign-in: single sign-on links them at their first
  sign-in, by their verified email address, and gives them their role.

The export document's `data` is the [backup format](#backups-and-import-in-server-mode) without the personal
language, and every record also names the users who created and last changed it:

```json
{
  "contract": 1,
  "app": "price-list-builder",
  "format": "price-list-builder-suite-export",
  "formatVersion": 1,
  "appVersion": "0.5.0",
  "exportedAt": "2026-12-08T10:15:00.000Z",
  "users": [{ "ref": "u1", "email": "maija@example.com", "name": "Maija Virtanen", "active": true, "prefs": {} }],
  "data": {
    "format": "price-list-builder-backup",
    "version": 1,
    "settings": { "vatRates": [{ "id": "a1b2...", "basisPoints": 2550, "label": "General rate" }], "defaultVatRateId": "a1b2...", "defaultCurrency": "EUR", "defaultTemplateId": "builtin-classic", "createdBy": null, "updatedBy": "u1" },
    "company": { "name": "Esimerkki Oy", "...": "...", "logo": { "type": "image/png", "data": "<base64>", "width": 360, "height": 360 }, "createdBy": null, "updatedBy": "u1" },
    "templates": [{ "id": "house", "name": "House style", "...": "...", "createdBy": "u1", "updatedBy": "u1" }],
    "priceLists": [{ "id": "3f0c2a9e-...", "name": "Office cleaning", "...": "as in a backup", "createdBy": "u1", "updatedBy": "u1" }]
  },
  "counts": { "templates": 1, "priceLists": 1 }
}
```

- `users`: every user of the app except the demo's example people, with a `ref` (`u` and the local id) that
  `createdBy` and `updatedBy` use, the email address in lower case, the name and whether the user is active.
  `prefs` is always empty: the interface language stays in each browser. `createdBy` and `updatedBy` are `null`
  when nobody is known (the settings and company details are created by the app itself).
- The templates and price lists are in the order they were stored, which is the order the app shows them in; the
  same data always gives the same document apart from `exportedAt`. Versions are not exported: imported records
  start again at version 1. An imported price list keeps its own creation and change times, which the dashboard's
  feed uses.
- The import validates `data` with the same code as a backup import, the logo included, so anything a backup may
  not hold is refused; like a backup, `data` may take at most 50 MB.

### API

The web page uses a small JSON API; every request needs the session cookie, and every change also the header
`X-Requested-With: price-list-builder`.

| Request | Role | Purpose |
|---|---|---|
| `GET /api/config` | – | `{"mode":"local"}` or `{"mode":"server", ...}` |
| `GET /api/auth/status` | – | The signed-in person and their role, or `null` |
| `POST /api/auth/logout` | – | Ends the session; answers the provider's sign-out address |
| `POST /auth/oidc/backchannel-logout` with `logout_token` | the provider's signed logout token | Ends the sessions of that sign-in (OpenID Connect Back-Channel Logout) |
| `GET /api/data` | viewer | All shared data and the version of each record |
| `PUT /api/priceLists/<id>`, `PUT /api/templates/<id>` | editor | Creates or changes a record: `{"data": ..., "version": n}` with the version the change is based on (0 for a new record). A stale version answers 409 with the current record. |
| `DELETE /api/priceLists/<id>`, `DELETE /api/templates/<id>` | editor | Deletes a record |
| `PUT /api/company/default`, `PUT /api/settings/default` | admin | Changes the company details or the shared settings |
| `GET /api/backup` | viewer | The shared data as a backup file |
| `POST /api/backup` | admin | Replaces all shared data with a backup |
| `GET /api/suite-bar` | viewer | The suite's notification count and administrators' messages, or 204 when there is no bar |
| `POST /api/suite-bar/messages/<id>/dismiss` | viewer | Dismisses an administrators' message; always 204 |
| `PUT /api/suite-bar/language` with `{language}` | viewer | Tells the suite the language (`fi` or `en`) the person chose in the app |
| `GET /healthz` | – | Health check |

Every record is validated with the same code as backups and CSV imports in the web page. The suite endpoints
(`/api/suite/...`, see above) are separate: they take the provider's bearer access token instead of the session
cookie and need no `X-Requested-With` header.

## Deployment

In local mode the application is a static site: `npm run build` (or a release archive) produces `index.html`, an
`assets` folder, `favicon.svg` and the service worker `sw.js`. It uses relative paths and hash-based addresses (`#/lists/…`), so it works from
any folder or subpath and needs no rewrite rules. Serve it over **HTTPS**; browsers keep IndexedDB data per origin
(scheme, host and port), so keep the same address once people use it.

**Docker:** the image (`ghcr.io/jsp-it/price-list-builder`, for `linux/amd64` and `linux/arm64`) runs a small
Node.js server as an unprivileged user that serves the site with the same security headers as
[nginx.conf](nginx.conf), works with a read-only root filesystem and has a health check (`/healthz`). Without
settings it runs in local mode and stores nothing; for server mode see [Server mode](#server-mode).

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

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers work too:
from version 0.8.0 `index.html` carries the same Content-Security-Policy itself. Only `frame-ancestors`, which stops other sites
from showing the app in a frame, needs the header.

**The service worker** (`sw.js`, for [offline use](#offline-use)) needs no settings of its own: the policy above allows it,
and browsers check it for a new version on every visit. If your server sends a `Cache-Control` header, send `no-cache`
for `index.html` and `sw.js`, as [nginx.conf](nginx.conf) and the Docker image do.

**On one computer without a web server:** run `npx vite preview` after `npm run build`, or any local static file server.
Opening `index.html` directly from the file system does not work, because browsers do not load JavaScript modules
from `file://` addresses.

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload
npm run lint         # ESLint
npm run typecheck    # TypeScript
npm test             # Vitest: money, VAT, CSV, storage, backups, logo validation, layout, PDF, UI and server tests
npm run build        # static site in dist/, the command-line tool in cli/dist/ and the server in server/dist/
npm run test:e2e     # builds, then tests local mode, offline use and the command-line tool in Chromium (Playwright)
npm run licenses     # licence check of production dependencies
```

The browser tests need Chromium once: `npx playwright install chromium`. With `E2E_CHANNEL=chrome` they use an
installed Chrome instead.

To try server mode locally, build the site and start the server from source with your provider's settings; it
serves `dist/` and the API on one port:

```bash
npm run build
PUBLIC_URL=http://localhost:8080 OIDC_ISSUER=... OIDC_CLIENT_SECRET=... DATABASE_PATH=./data/price-list-builder.db \
  npm run dev:server
```

Project layout:

| Path | Contents |
|---|---|
| `src/domain` | Data model, money and VAT arithmetic, defaults and sample data |
| `src/io` | CSV import and export, JSON backups, logo validation, file helpers |
| `src/storage` | IndexedDB database, the server-mode storage and the application state |
| `src/session.tsx`, `src/pages/SignInPage.tsx` | Mode detection, signed-in person and roles in the web page |
| `src/document` | Document layout, fonts and PDF rendering |
| `src/components`, `src/pages` | React user interface |
| `src/i18n` | Finnish and English texts |
| `cli` | The command-line tool; its rules come from `src` |
| `e2e` | Browser tests: local mode connects nowhere and works offline, server mode stores nothing shared in the browser, and the tool makes the same PDF as the app |
| `server/src` | The server: settings, single sign-on, sessions, SQLite database, API and suite endpoints |
| `server/test` | Server tests with a stand-in OpenID Connect provider |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |

## Security

- **Local mode:** nothing leaves the device; the page makes no network requests apart from loading its own files
  and asking `api/config` once at start. A browser test goes through the app and checks every request.
- **Server mode:** single sign-on uses the authorization code flow with PKCE, `state` and `nonce`, and ID tokens are
  checked for their signature, issuer, audience, expiry and nonce. Sessions use a random 256-bit token in an
  `HttpOnly`, `SameSite=Strict` cookie (`Secure` by default in the image); only its SHA-256 hash is stored, and
  sessions expire after inactivity and after a maximum age. Every change needs the `X-Requested-With` header on top
  of the cookie, every role is checked on the server, and every record is validated with the backup validation. The
  database file is created with `0600` permissions. API responses are `no-store`. With `SUITE_URL`, the provider's
  tokens for the suite bar stay on the server, encrypted in the session, and are deleted at sign-out.
- Both modes have a strict Content-Security-Policy without inline scripts or styles, in the headers and in
  `index.html`, and the server sends `X-Frame-Options: DENY`, `nosniff` and `Referrer-Policy: no-referrer`.

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).
