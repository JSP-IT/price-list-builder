# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.2] - 2026-12-07

### Changed

- The container image is built on `nginxinc/nginx-unprivileged:1.31-alpine` (was 1.29). The app itself is unchanged.

## [0.1.1] - 2026-12-06

### Added

- Container images for `linux/amd64` and `linux/arm64` on GitHub Container Registry (`ghcr.io/jsp-it/price-list-builder:0.1.1` and
  `:0.1`), published by the release workflow. The image is also part of the JSP Business Suite.

## [0.1.0] - 2026-12-05

### Added

- Price lists with heading, introduction, validity period, terms, currency and document language.
- Categories and rows with name, description, unit, price, VAT rate and starting price.
- Drag-and-drop ordering of categories and rows with mouse, touch and keyboard.
- Prices entered including or excluding VAT, shown excluding, including or both; configurable VAT rates.
- Exact money arithmetic in whole cents with one documented rounding rule.
- Company details and PNG or JPEG logo.
- Four built-in templates and editable own templates: layout, font, size, colours, page size, logo and columns.
- Live preview with the same pages as the PDF.
- PDF export in the browser with repeated table headers, page numbers and a contact footer.
- CSV import with per-row validation and a check before importing; CSV export for spreadsheets.
- JSON backup and restore of all data, validated before anything is replaced.
- Sample price lists in Finnish and English.
- Finnish and English user interface; desktop and mobile layouts.
- Docker image (unprivileged nginx with a strict Content-Security-Policy), CI and release workflow.

[Unreleased]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/JSP-IT/price-list-builder/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/price-list-builder/releases/tag/v0.1.0
