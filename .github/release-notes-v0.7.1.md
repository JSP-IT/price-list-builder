Fixes a console error on static hosts and makes the sample price lists consistent. Worth updating when convenient.

## Fixed

- A static host (the release archives, nginx) no longer answers the start-up mode check `GET /api/config` with 404, which browsers showed as an error in the console. The build now has its own `api/config` file that answers local mode; the Node.js server keeps answering the check itself.
- The sample price lists appear in the same order every time (the first sample first), instead of an order that changed between loads.
- The Finnish sample price lists are now the same as the English ones: no extra sentence in the cleaning price list, and the same prices and notes (prices including VAT) in the English-language list of the Finnish samples.

## Changed

- The README screenshots now also come in Finnish (`docs/screenshots/fi/`).

## Update

Pull the new image and restart the container, or replace the static files with the new archive. Nothing else changes: no new settings and no database changes.

Use `ghcr.io/jsp-it/price-list-builder:0.7.1` (or `:0.7`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
