Price List Builder takes part in the JSP Business Suite's new demo button and calendars. Administrators of the suite can fill the app with realistic example price lists and remove them again without touching real data. Local mode is unchanged.

## Added

- **Demo data for JSP Business Suite:** `GET`, `POST` and `DELETE /api/suite/demo`. Adding (administrators only) creates the price lists of an example cleaning and property services company in Finnish or English: 13 price lists, three templates and three example people, with changes earlier today so that the dashboard's numbers and "Today" feed have something to show. Empty company details and default settings are filled in too.
- Every demo record is marked in the database, and removing the demo data deletes those records and nothing else. A real price list that uses a demo template switches to the default template, and company details and settings get their earlier state back unless someone has changed them. The example people have `.invalid` email addresses and are deactivated, so nobody can sign in as them.
- **Agenda for the suite's calendars:** `GET /api/suite/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<IANA zone>`, up to 92 days. Price lists have no due dates, so the agenda is always empty.

## Changed

- The suite summary shows the number of price lists without rows as a warning when there are some.

## Update

Pull the new image and restart the container. In server mode the database gets one new migration at start; nothing else changes. The web page's own "Load sample price lists" works as before.

The image (`ghcr.io/jsp-it/price-list-builder:0.3.0`, also `:0.3`) is built for `linux/amd64` and `linux/arm64`. Check the static site archives with `sha256sum -c SHA256SUMS --ignore-missing`.
