# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/price-list-builder/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.7.x | Yes |
| 0.6.x | No (update to 0.7) |
| 0.5.x | No (update to 0.7) |
| 0.4.x | No (update to 0.7) |
| 0.3.x | No (update to 0.7) |
| 0.2.x | No (update to 0.7) |
| 0.1.x | No (update to 0.7; local mode is unchanged) |

## Scope

Of particular interest: cross-site scripting through price-list text, CSV files, backups or logos; formula
injection through CSV exports; files that make the application hang or crash the browser tab; anything that sends
data off the device in local mode; and in server mode, ways around sign-in, sessions or roles, cross-site request
forgery, and data that the server stores without validating it.

## How the application handles your data

- **Local mode (the default): no server, no accounts, no external services.** The application is a static web page.
  Price lists, templates, company details and settings are stored only in the browser's IndexedDB on the user's
  device. The application makes no network requests apart from loading its own files and asking the site's
  `/api/config` once at start whether it runs in server mode.
- **Server mode (optional):** the data is stored on the organisation's own server in SQLite and shared by everyone
  who may sign in. It is sent only between the browser and that server; the server talks only to the configured
  single sign-on provider and, with `SUITE_URL`, to the suite dashboard for the suite bar.
  - Sign-in only through OpenID Connect (authorization code flow with PKCE, `state` and `nonce`); ID tokens are
    checked for their signature, issuer, audience, expiry and nonce. There are no passwords in the app.
  - Sessions use a random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` by default in the
    image). Only the token's SHA-256 hash is stored. Sessions expire after inactivity and after a maximum age, and
    signing out also ends the session at the provider.
  - Every change needs the `X-Requested-With: price-list-builder` header, which browsers cannot send cross-site
    without CORS (not enabled), on top of the `SameSite=Strict` cookie.
  - Roles (`viewer`, `editor`, `admin`) come from the provider and are checked by the server on every request; a
    person without a role gets no access. The suite endpoints (summary, feed, agenda, demo data, catalog) accept only signed
    access tokens whose audience includes the app's client, as a bearer token in the `Authorization` header, which
    browsers never add by themselves; adding and removing demo data needs the `admin` role. Demo users have
    `.invalid` email addresses, no single sign-on subject and are deactivated, so nobody can sign in as them or be
    linked to them.
  - Moving to another suite installation (`/api/suite/export` and `/api/suite/import`) needs the `admin` role and the
    provider's access token; the person is checked before the body of an import is read. The export holds the shared
    data and each user's email address, name and whether they are active, never their provider subject, role,
    sessions or tokens. An import is validated completely with the backup import's code, the logo included, before
    anything is written, and runs in one transaction; it is refused when the app already has own templates or price
    lists. Users it creates have no sign-in and the lowest role until single sign-on links them by their verified
    email address.
  - The suite bar (with `SUITE_URL` and single sign-on): the server keeps the provider's access and refresh tokens
    only for this, encrypted with AES-256-GCM (a key derived from the client secret, bound to the session) in the
    session's row; they never reach the browser and are deleted at sign-out or when a refresh is refused. The server
    sends the dashboard (`SUITE_INTERNAL_URL`, default `SUITE_URL`) only the person's access token, the page's
    language and, for a dismissal, the message's id. Calls have 3 seconds and follow no redirects. The dashboard's
    answer is treated as untrusted: it is validated (count, at most 10 messages, lengths, `http`/`https` links only,
    the panel link only under `SUITE_URL`) and rendered as plain text. Both routes need the session, the dismissal
    also the `X-Requested-With` header, and both are rate limited per client address.
  - Every record is validated with the same code as backup imports (types, lengths, identifiers, colours, dates,
    VAT and template references, the logo image) before it is stored; request bodies are size-limited. SQL uses
    bound parameters only. The database file is created with `0600` permissions.
- **Isolated mode (from version 0.8.0):** with `ISOLATED_MODE=true` the server makes no outbound connections. It serves
  local mode only; together with `OIDC_ISSUER`, or with any other value than `true` or `false`, it refuses to start.
- **Offline copy (from version 0.9.0):** a service worker stores the application's own files, and only them, in the
  browser's cache, so that the page opens without a network connection. It handles only the page and those files, never
  the API or sign-in, and it stores no answers of the server: the shared price lists are never in the browser's storage.
  Without the server, a browser that has used server mode shows only that the server cannot be reached.
- **Command-line tool (from version 0.8.0):** `price-list-pdf.mjs` reads the backup and the CSV file it is given and writes one
  PDF. It has no network code, runs with `docker run --network none`, and checks both files with the same code as the app.
- **Output:** all text is rendered through React, which escapes it, and the PDF is drawn with pdf-lib as plain text.
  ESLint refuses raw HTML in the source. A strict Content-Security-Policy (in [nginx.conf](nginx.conf), sent by
  the server of the Docker image and written in `index.html`) allows scripts, styles and fonts only from the site itself, images only from the site and `data:` or
  `blob:` URLs, no plugins, no framing and no form submissions.
- **Logos:** only PNG and JPEG files up to 2 MB and 5,000 × 5,000 pixels are accepted. The type is decided from the
  file's own bytes, not its name. The PNG chunk structure and checksums, or the JPEG end marker, are checked before
  the image is decoded, and the image must decode before it is stored. SVG is refused because it can contain
  scripts.
- **CSV import:** files are limited to 2 MB and 5,000 rows; every field is checked for length, amounts and VAT rates.
  Nothing is imported before the user confirms. **CSV export** prefixes cells that start with `=`, `+`, `-`, `@`, tab
  or carriage return with an apostrophe so that spreadsheet programs do not run them as formulas.
- **Backups:** a backup is validated completely before it replaces anything: types, lengths, identifiers, colours,
  dates, enumerations, VAT and template references, and the logo image. Unknown fields are dropped. The data is then
  written in one transaction (IndexedDB in local mode, SQLite in server mode, where only administrators may import).

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy. From version 0.8.0 `index.html` carries the same policy for hosts that send no headers, except
  `frame-ancestors`, which works only as a header.
- Do not add analytics or other third-party scripts: they would be able to read the price lists in the browser.
- In server mode, serve the app over HTTPS through a reverse proxy, keep `COOKIE_SECURE` on, keep the client secret
  in a file (`OIDC_CLIENT_SECRET_FILE`) rather than in the environment where possible, keep the `/data` volume on an
  encrypted disk and back it up, and give people the least privileged role they need.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the price lists.

## Known limitations

- In local mode data lives in one browser on one device. Clearing site data deletes it; users should export backups
  regularly.
- In server mode the latest save wins only when it is based on the latest version: a save based on an older version
  is refused and the person sees the latest version, so their unsaved change to that record is lost and must be made
  again.
- Backups are plain JSON files and are not encrypted.
- The standard PDF fonts cover Western European characters only; other characters are printed as “?”.
- PDFs are not tagged for accessibility.
