Price List Builder can now run as a shared app for a whole organisation. The new, optional server mode signs people in with single sign-on and keeps the price lists on your server; without any settings the app is the same browser-only app as before.

## Added

- **Server mode**, switched on with `OIDC_ISSUER`: sign-in through OpenID Connect (for example the Keycloak of JSP Business Suite), and the price lists, templates, company details, logo and business settings stored on the server in SQLite and shared by everyone who may use the app. There is no password sign-in.
- **Roles** from the provider: `viewer` (read only), `editor` (price lists and templates) and `admin` (also company details, shared settings and importing a backup that replaces the shared data). People without a role get no access.
- **Working together:** when two people change the same price list, the later save is refused and the latest version is shown. The shared data reloads when you come back to the tab, and a failed save stays visible with an explanation.
- **JSP Business Suite dashboard:** `GET /api/suite/summary` (price lists, changed in the last 30 days, without rows) and `GET /api/suite/feed` (price lists created or changed today, with who did it).
- Backups in server mode: everyone can export the shared data; administrators can import a backup, for example one exported in local mode.

## Changed

- The container image runs a small Node.js 24 server instead of nginx: unprivileged, read-only root filesystem friendly, with a health check at `/healthz` and the same security headers. Without settings it runs in local mode and stores nothing, so existing deployments keep working unchanged.
- The web page asks `/api/config` once at start to learn the mode. The static site archives below still work on any static host, in local mode.

## Update

Local mode: pull the new image and restart the container; nothing else changes. JSP Business Suite moves to this version, with server mode and single sign-on set up, in its next release.

Server mode: see "Server mode" in the README for the settings, the provider registration and a compose example. Give the container a volume at `/data` for the database.

The image (`ghcr.io/jsp-it/price-list-builder:0.2.0`, also `:0.2`) is built for `linux/amd64` and `linux/arm64`. Check the static site archives with `sha256sum -c SHA256SUMS --ignore-missing`.
