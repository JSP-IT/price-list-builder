Dark theme: Price List Builder now follows the device's light or dark setting, like the JSP-IT Business Suite dashboard. Every screen of the editor turns dark, in local mode and in server mode, including the sign-in page; buttons, form fields, dialogs and notices keep readable contrast.

The price list document itself does not change: the preview pages and the PDF keep the company's colours and logo on a white page, and printing stays light.

Nothing else changes: no new settings and no database changes. Pull the new image and restart the container.

Use `ghcr.io/jsp-it/price-list-builder:0.5.1` (or `:0.5`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
