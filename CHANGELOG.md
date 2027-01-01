# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.0] - 2027-01-01

### Added

- The app works **offline** in local mode: after the first visit over HTTPS (or on `localhost`) you can open and edit price lists, and make PDF and CSV files and backups without a
  network, also after closing the browser. New versions come by themselves when there is a connection, and never disturb
  an open page. Nothing changes in server mode: it needs the server, and nothing shared is stored in the browser.

### Changed

- A browser that has used the app in server mode tells that the server cannot be reached when there is no connection.
  Before, it could open empty local price lists instead.

## [0.8.0] - 2026-12-26

### Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays
  signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- A command-line tool, `price-list-pdf`, makes the PDF price list from a backup of the app and, if you want, a CSV file of
  new prices, for example in a monthly scheduled job. The document is the same as from the app. It has a package of its
  own in the release and is also in the container image; see "PDF price lists from the command line" in the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works
  in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells
  why, so that nobody opens connections by mistake.

### Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the
  language in the app changes it in the whole suite, and restoring a backup in server mode no longer changes it.
- The header fits at every width. In server mode its parts were on top of each other on tablets and small laptops, and
  the last page of the menu was cut on phones. The menu is now on a row of its own when there is no room beside it,
  and behind a menu button on phones.
- The settings page no longer scrolls sideways on narrow phones: a long button text goes on two lines, and the VAT rates
  scroll on their own when they do not fit.
- A grey smudge in the top left corner is gone: it was the shadow of the hidden link that skips to the content.

### Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and
  always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name.
- In Finnish, the app is called *Hinnastotyökalu* everywhere, as the other apps of Business Suite have their Finnish
  names. Earlier the sign-in error page and the information of a Finnish PDF price list had the English name.
- The dashboard's Today in Business Suite can show only your own changes of the price lists (**Only my tasks**).
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The
  protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode
  and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with
  the other JSP-IT applications.

## [0.7.2] - 2026-12-26

### Changed

- The example data that JSP-IT Business Suite adds is now that of the example company the suite's apps share: its
  people are the same as in the other apps.

## [0.7.1] - 2026-12-14

### Fixed

- A static host (the release archives, nginx, `vite preview`) no longer answers the start-up mode check
  `GET /api/config` with 404, which browsers showed as an error in the console: the build has its own `api/config`
  file that answers local mode. The Node.js server keeps answering the check itself.
- The sample price lists appear in the same order every time (the first sample first), instead of an order that
  changed between loads because all three had the same time.
- The Finnish sample price lists are now the same as the English ones: the cleaning price list no longer has an
  extra sentence in its introduction, and the English list of the Finnish samples shows the same prices and notes as
  the Finnish list of the English samples (prices including VAT).

### Changed

- The README screenshots now also come in Finnish (`docs/screenshots/fi/`), taken by the same script run.

## [0.7.0] - 2026-12-13

### Added

- The suite bar of JSP-IT Business Suite (server mode with `SUITE_URL` and single sign-on): a notification bell next to the link back to the dashboard, with the number of the person's unread notifications from all the apps of the suite (`99+` above 99) and a link to the dashboard's notification panel, and the suite administrators' messages as "Notice" or "Warning" banners under the header, with "Read more" and "Dismiss". A dismissed message goes away in every app of the suite. A polite announcement tells when the number grows while the page is open. Finnish and English, light and dark theme.
- `GET /api/suite-bar` and `POST /api/suite-bar/messages/<id>/dismiss` for the page. The server asks the dashboard with the person's own access token, at most 3 seconds per call and without following redirects, validates the answer as untrusted input and keeps it for a minute per session. When there is no bar, the answer is 204 and the page shows nothing new. Both routes are rate limited per client address (new dependency @fastify/rate-limit, MIT).
- New setting `SUITE_INTERNAL_URL`: the dashboard's address as the server reaches it, by default `SUITE_URL`.
- With `SUITE_URL`, the server keeps the provider's access and refresh tokens for the suite bar: encrypted in the session's row of the database, refreshed shortly before they expire (one refresh per session at a time) and deleted at sign-out or when a refresh is refused. They never reach the browser. The sessions table gets a new column, added automatically at start.

### Notes

- The app has no notifications of its own for the bell: the price lists are shared by everyone and have no owner, assignee or due date. `GET /api/suite/notifications` answers 404, which the dashboard reads as "no notifications".

## [0.6.0] - 2026-12-12

### Added

- The suite catalog looks up items by id: `GET /api/suite/catalog?ids=<id>,<id>` (1 to 50 item ids) gives only those items, with their current prices, so that another app can tell when a price has changed since it took the item. Quotation Calculator 0.8.0 uses it to show a hint on quotation rows added from a price list. An id that no longer exists is missing from the answer; with `ids`, the limit is 50 unless given. Ids that are not item ids, more than 50 ids or an empty list answer 400.

## [0.5.1] - 2026-12-08

### Added

- Dark theme: follows the device's light or dark setting. Only the editor turns dark: the price list document itself (the preview pages and the PDF, with the company's colours and logo) stays as it is, and printing stays light.

## [0.5.0] - 2026-12-08

### Added

- Moving to another JSP-IT Business Suite installation (server mode): `GET /api/suite/export` gives all shared data
  (settings, company details with the logo, own templates and price lists) and its users as one export document,
  without demo data or anything about sign-in; `GET /api/suite/import` tells whether the app is empty enough for an
  import; and `POST /api/suite/import` imports a document into an empty app in one transaction, after validating
  all of it with the backup import's code. Records keep their ids, people are matched by email address or added
  without a sign-in, demo data is removed first, and nothing is sent. Administrators only, with the provider's
  access token. The document's `data` is the backup format; see the README.
- The database remembers the id of the export imported last (a new table, created automatically at start).

## [0.4.1] - 2026-12-08

### Changed

- Clearer Finnish in the JSP-IT Business Suite dashboard's feed: "Loi Maija Virtanen" and "Muutti Maija Virtanen" instead of "Luoja: Maija Virtanen" and "Muuttaja: Maija Virtanen".

## [0.4.0] - 2026-12-08

### Added

- Suite endpoint `GET /api/suite/catalog?q=&limit=` for the suite's other apps, such as Quotation Calculator: the
  priced rows of the price lists (name, description, unit, price as a decimal string, currency, the row's VAT rate
  and whether the price includes VAT), searchable by name and description, at most 50 at a time, for any role.

### Changed

- The suite is now called JSP-IT Business Suite (it was JSP Business Suite), also in the link back to the suite.

## [0.3.0] - 2026-12-08

### Added

- Suite endpoint `GET /api/suite/agenda?from=&to=&tz=` for the suite's calendars (up to 92 days); always empty,
  because price lists have no due dates.
- Suite endpoint `GET`, `POST` and `DELETE /api/suite/demo` that shows, adds (administrators, in Finnish or English)
  and removes marked example data: 13 price lists, three templates and three example people who cannot sign in.

### Changed

- The suite summary shows the number of price lists without rows as a warning when there are some.

## [0.2.0] - 2026-12-07

### Added

- Optional server mode, switched on with `OIDC_ISSUER`: people sign in with single sign-on (OpenID Connect, for
  example the Keycloak of JSP Business Suite), and the price lists, templates, company details, logo and business
  settings are stored on the server in SQLite and shared by the organisation. There is no password sign-in.
- Roles from the provider: viewers see a read-only app, editors change price lists and templates, administrators
  also change the company details and shared settings and may import a backup that replaces the shared data. A
  person without a role gets no access.
- Two people changing the same record: the later save is refused and the latest version is shown. The shared data is
  reloaded when the page becomes visible again; a failed save stays visible with an explanation and is retried.
- Signed-in person, sign-out (also at the provider) and a link back to the suite in the header; a "You have signed
  out." page with a sign-in button.
- Suite endpoints `GET /api/suite/summary` (number of price lists, changed in the last 30 days, without rows) and
  `GET /api/suite/feed` (price lists created or changed during the day, with who did it).
- Settings `PUBLIC_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (or `_FILE`), `OIDC_PROVIDER_NAME`,
  `SUITE_URL`, `DATABASE_PATH`, `COOKIE_SECURE`, `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS`, `TZ`, `HOST`, `PORT`
  and `LOG_LEVEL`; the server refuses to start with a clear message when they are incomplete.

### Changed

- The container image runs a small Node.js 24 server (`node:24-alpine`, unprivileged, read-only root filesystem
  friendly, health check at `/healthz`) instead of nginx. It sends the same security headers. Without settings it
  runs in local mode exactly as before and stores nothing.
- The web page asks `/api/config` once at start to learn the mode; on a static host it stays in local mode.
- In server mode the interface language is a personal choice kept in the browser.

## [0.1.2] - 2026-12-07

### Changed

- The container image is built on `nginxinc/nginx-unprivileged:1.31-alpine` (was 1.29). The app itself is unchanged.

## [0.1.1] - 2026-12-06

### Added

- Container images for `linux/amd64` and `linux/arm64` on GitHub Container Registry (`ghcr.io/jsp-it/price-list-builder:0.1.1` and
  `:0.1`), published by the release workflow. The image is also part of the JSP Business Suite.

## [0.1.0] - 2026-12-05

### Added

- Price lists with heading, introduction, validity period, terms, currency and document language.
- Categories and rows with name, description, unit, price, VAT rate and starting price.
- Drag-and-drop ordering of categories and rows with mouse, touch and keyboard.
- Prices entered including or excluding VAT, shown excluding, including or both; configurable VAT rates.
- Exact money arithmetic in whole cents with one documented rounding rule.
- Company details and PNG or JPEG logo.
- Four built-in templates and editable own templates: layout, font, size, colours, page size, logo and columns.
- Live preview with the same pages as the PDF.
- PDF export in the browser with repeated table headers, page numbers and a contact footer.
- CSV import with per-row validation and a check before importing; CSV export for spreadsheets.
- JSON backup and restore of all data, validated before anything is replaced.
- Sample price lists in Finnish and English.
- Finnish and English user interface; desktop and mobile layouts.
- Docker image (unprivileged nginx with a strict Content-Security-Policy), CI and release workflow.

[Unreleased]: https://github.com/JSP-IT/price-list-builder/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/JSP-IT/price-list-builder/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/JSP-IT/price-list-builder/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/JSP-IT/price-list-builder/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/JSP-IT/price-list-builder/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/price-list-builder/releases/tag/v0.1.0
