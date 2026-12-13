Price List Builder in server mode now shows the suite bar of JSP-IT Business Suite: a notification bell with the person's unread notifications from all the apps of the suite, and the suite administrators' messages as banners. Local mode is unchanged.

## Added

- **Notification bell** next to the link back to the dashboard (with `SUITE_URL` and single sign-on). It links to the dashboard's notification panel and shows the number of unread notifications (`99+` above 99); screen readers hear "Notifications, 3 unread", and a polite announcement tells when the number grows while the page is open.
- **Administrators' messages** under the header, as "Notice" or "Warning", with an optional "Read more" link and a "Dismiss" button. A dismissed message goes away in every app of the suite, and focus moves to the page's content.
- `GET /api/suite-bar` and `POST /api/suite-bar/messages/<id>/dismiss` for the page. The server asks the dashboard with the person's own access token (at most 3 seconds, no redirects), validates the answer and keeps it for a minute per session. Without a bar the answer is 204, and nothing changes on the page. Both routes are rate limited per client address.
- The provider's access and refresh tokens are kept on the server when `SUITE_URL` is set: encrypted in the session, refreshed shortly before they expire, and deleted at sign-out. They never reach the browser.
- The app has no notifications of its own: price lists are shared by everyone and have no owner or due date, so the dashboard's bell counts only the other apps' notifications.

## Update

Pull the new image and restart the container. The database gets a new column in the sessions table automatically at start. Optional new setting: `SUITE_INTERNAL_URL`, the dashboard's address as the server reaches it (default `SUITE_URL`). People signed in before the update see the bell after their next sign-in.

Use `ghcr.io/jsp-it/price-list-builder:0.7.0` (or `:0.7`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
