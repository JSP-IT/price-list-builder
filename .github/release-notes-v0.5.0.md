Price List Builder in server mode can now move all its shared data to another JSP-IT Business Suite installation, for example from a hosted suite to your own server: the suite's dashboard exports every app's data in one package and imports it into the apps of a new, empty installation. Local mode is unchanged.

## Added

- **Export** (`GET /api/suite/export`): the shared settings (VAT rates, default currency and template), the company details with the logo, the own templates and the price lists, and the app's users, as one JSON document. Demo data is left out, and so is everything about sign-in: no provider subjects, roles, sessions or tokens. The document's `data` is the backup format without the personal language, with the users who created and last changed each record; the README describes it.
- **Import** (`POST /api/suite/import`): into an app without own templates or price lists only (settings, company details, users and demo data do not count), all or nothing in one transaction. The whole document is validated with the backup import's code, the logo included, before anything is written; a broken reference, an invalid value or a newer format changes nothing. Demo data is removed first, the settings and company details are replaced, and every template and price list keeps its id, so links to them and the catalog's item ids keep working.
- **People:** matched by email address without regard to case, so the administrator who imports and anyone who has signed in already keep their user. Everyone else gets a user without a sign-in and with the lowest role, deactivated if they were; single sign-on links them at their first sign-in and gives them their role.
- **Status** (`GET /api/suite/import`): whether the app is empty, what makes it not empty, whether demo data is there and which export was imported last.
- All three are for administrators, with the provider's access token, and are not available in local mode. Importing sends nothing to anyone.

## Update

Pull the new image and restart the container. In server mode the database gets a table for the last import automatically at start. Nothing else changes: no new settings.

The image (`ghcr.io/jsp-it/price-list-builder:0.5.0`, also `:0.5`) is built for `linux/amd64` and `linux/arm64`. Check the static site archives with `sha256sum -c SHA256SUMS --ignore-missing`.
