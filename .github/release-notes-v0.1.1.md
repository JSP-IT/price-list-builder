Price List Builder is now available as a container image, ready to run with Docker or as part of the JSP Business Suite. The app itself is unchanged from 0.1.0.

## Container image

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/price-list-builder:0.1
```

Then open http://localhost:8080. The image (`ghcr.io/jsp-it/price-list-builder:0.1.1`, also `:0.1`) is built for `linux/amd64` and `linux/arm64` and serves the static site with an unprivileged nginx and a strict Content-Security-Policy. It stores no data: everything stays in each user's own browser.

The static site archives below work as before; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
