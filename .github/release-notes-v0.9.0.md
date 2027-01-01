Price List Builder 0.9.0 works without a network in local mode.

## Added

- The app works **offline** in local mode: after the first visit over HTTPS (or on `localhost`) you can open and edit price lists, and make PDF and CSV files and backups without a network, also after closing the browser. New versions come by themselves when there is a connection, and never disturb an open page. Nothing changes in server mode: it needs the server, and nothing shared is stored in the browser.

## Changed

- A browser that has used the app in server mode tells that the server cannot be reached when there is no connection. Before, it could open empty local price lists instead.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The database is updated by itself at the start. The new settings are optional; without them nothing changes.

Business Suite 0.20.0 uses this version. Update there the whole suite as its README tells; an older suite stays with version 0.8.

Use `ghcr.io/jsp-it/price-list-builder:0.9.0` (or `:0.9`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
