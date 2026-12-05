# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/price-list-builder/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Scope

Of particular interest: cross-site scripting through price-list text, CSV files, backups or logos; formula
injection through CSV exports; files that make the application hang or crash the browser tab; and anything that
sends data off the device.

## How the application handles your data

- **No server, no accounts, no external services.** The application is a static web page. Price lists, templates,
  company details and settings are stored only in the browser's IndexedDB on the user's device. The application
  makes no network requests apart from loading its own files.
- **Output:** all text is rendered through React, which escapes it, and the PDF is drawn with pdf-lib as plain text.
  ESLint refuses raw HTML in the source. A strict Content-Security-Policy (in [nginx.conf](nginx.conf) and the
  Docker image) allows scripts, styles and fonts only from the site itself, images only from the site and `data:` or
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
  written in one IndexedDB transaction.

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy.
- Do not add analytics or other third-party scripts: they would be able to read the price lists in the browser.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the price lists.

## Known limitations

- Data lives in one browser on one device. Clearing site data deletes it; users should export backups regularly.
- Backups are plain JSON files and are not encrypted.
- The standard PDF fonts cover Western European characters only; other characters are printed as “?”.
- PDFs are not tagged for accessibility.
