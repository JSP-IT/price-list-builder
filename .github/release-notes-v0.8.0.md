Price List Builder 0.8.0 fits Business Suite 0.19.0: one language and one sign-out in the whole suite, the same link back in every header, and a more complete **Today** on the dashboard. Without the suite the app works as before, and it can also be isolated from all networks.

## Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- A command-line tool, `price-list-pdf`, makes the PDF price list from a backup of the app and, if you want, a CSV file of new prices, for example in a monthly scheduled job. The document is the same as from the app. It has a package of its own in the release and is also in the container image; see "PDF price lists from the command line" in the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells why, so that nobody opens connections by mistake.

## Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name.
- In Finnish, the app is called *Hinnastotyökalu* everywhere, as the other apps of Business Suite have their Finnish names. Earlier the sign-in error page and the information of a Finnish PDF price list had the English name.
- The dashboard's Today in Business Suite can show only your own changes of the price lists (**Only my tasks**).
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with the other JSP-IT applications.

## Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the language in the app changes it in the whole suite, and restoring a backup in server mode no longer changes it.
- The header fits at every width. In server mode its parts were on top of each other on tablets and small laptops, and the last page of the menu was cut on phones. The menu is now on a row of its own when there is no room beside it, and behind a menu button on phones.
- The settings page no longer scrolls sideways on narrow phones: a long button text goes on two lines, and the VAT rates scroll on their own when they do not fit.
- A grey smudge in the top left corner is gone: it was the shadow of the hidden link that skips to the content.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The database is updated by itself at the start. `ISOLATED_MODE` is a new, optional setting; without it nothing changes.

Business Suite 0.19.0 uses this version. Update there the whole suite and run its `upgrade.sh`, which makes signing out reach every app; an older suite stays with version 0.7.

Use `ghcr.io/jsp-it/price-list-builder:0.8.0` (or `:0.8`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
