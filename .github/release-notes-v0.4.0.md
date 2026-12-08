Price List Builder now serves its price lists to the other apps of JSP-IT Business Suite (the suite's new name; it was JSP Business Suite). Quotation Calculator can add a product with its price and VAT rate from a price list to a quotation. Local mode is unchanged.

## Added

- **Catalog for the suite's other apps:** `GET /api/suite/catalog?q=<text>&limit=<n>`. Another app of the suite calls it from its server with the signed-in person's own access token; any role may ask. It answers the priced rows of the price lists, sorted by price list and then in the order of the list, searchable by the row's name and description, 20 at a time by default and at most 50.
- Each item has the row's name, description and unit, the price exactly as typed in the row (a decimal string such as `"42.50"`, never a float), the list's currency, the row's VAT rate in percent and whether the price includes VAT, as the list says. Headings and rows without a name are left out, and the suite's example data is included. The README describes how every field maps to the price list.

## Changed

- The suite is now called JSP-IT Business Suite in the app's link back to the suite and in the README.

## Update

Pull the new image and restart the container. No new settings and no database changes: Price List Builder only answers the catalog and calls no other app.

The image (`ghcr.io/jsp-it/price-list-builder:0.4.0`, also `:0.4`) is built for `linux/amd64` and `linux/arm64`. Check the static site archives with `sha256sum -c SHA256SUMS --ignore-missing`.
