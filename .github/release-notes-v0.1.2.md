Maintenance release: the container image is built on a newer nginx. The app itself is unchanged from 0.1.1.

## Changed

- The container image now uses `nginxinc/nginx-unprivileged:1.31-alpine` (was 1.29).

## Update

Pull the new image and restart the container. In JSP Business Suite, run `docker compose pull` and `docker compose up -d` in the suite's folder.

The image (`ghcr.io/jsp-it/price-list-builder:0.1.2`, also `:0.1`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
