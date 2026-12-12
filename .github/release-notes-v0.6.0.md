Price List Builder in server mode now tells the suite's other apps the current price of an item they took earlier. Quotation Calculator 0.8.0 uses it to show a hint on quotation rows added from a price list when the price here has changed since, with a button that takes the new price. Local mode is unchanged.

## Added

- **Catalog lookup by id** (`GET /api/suite/catalog?ids=<id>,<id>`): 1 to 50 item ids separated by commas give only those items, with their current name, price, VAT rate and currency. An item that no longer exists (its row or price list was removed, or the row lost its name) is simply missing from the answer. With `ids` the limit is 50 unless given, and `q` still applies. Ids that are not item ids, more than 50 ids or an empty list answer 400 with `"error": "validation"`.
- The lookup is for every role, like the search, and needs the provider's access token as before. Price List Builder still calls no other app.

## Update

Pull the new image and restart the container. Nothing else changes: no new settings and no database changes.

Use `ghcr.io/jsp-it/price-list-builder:0.6.0` (or `:0.6`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
