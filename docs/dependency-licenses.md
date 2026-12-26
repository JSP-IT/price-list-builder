# Dependency license review

Price List Builder is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
dependencies that are bundled into the application were reviewed.

## Web application

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | 11 (react, react-dom, pdf-lib, @pdf-lib/standard-fonts, @pdf-lib/upng, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @dnd-kit/accessibility, and the type packages @types/react and csstype) | Yes |
| ISC | 1 (lucide-react) | Yes (permissive, MIT-equivalent) |
| MIT AND Zlib | 1 (pako, used by pdf-lib for compression) | Yes (both permissive; keep the notices) |
| 0BSD | 2 (two versions of tslib) | Yes (public-domain equivalent) |

## Server (container image, version 0.2.0 and later)

The optional server is distributed in the container image together with its runtime dependencies. They were
reviewed for v0.2.0:

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | Fastify 5 and its parts (fastify, @fastify/static, @fastify/send, find-my-way, avvio, fast-json-stringify, ajv, pino and others), openid-client, oauth4webapi, jose, zod, pdf-lib (shared validation of logos) | Yes |
| BSD-3-Clause | fast-uri, light-my-request, secure-json-parse | Yes (permissive; keep the notices) |
| ISC | fastq, inherits, setprototypeof, split2, semver | Yes (permissive, MIT-equivalent) |
| BlueOak-1.0.0 | glob, minimatch, path-scurry, lru-cache, minipass, @isaacs/nonrecursive-glob-match (used by @fastify/static) | Yes (permissive) |
| MIT AND Zlib | pako (through pdf-lib) | Yes (both permissive; keep the notices) |

Added later: @fastify/rate-limit and its dependency ip-address (both MIT) in v0.7.0, for the rate limit of the suite
bar's routes.

The database is SQLite through Node.js's built-in `node:sqlite` module (SQLite is in the public domain), so the
image contains no native add-ons.

## Command-line tool (from version 0.8.0)

`price-list-pdf.mjs` is one file that contains the parts of pdf-lib it uses, with @pdf-lib/standard-fonts, @pdf-lib/upng
(all MIT), pako (MIT AND Zlib) and tslib (0BSD). The build writes their licence texts to `THIRD-PARTY-LICENSES.md`, which
is beside the tool in its release package and in the container image.

## All of them

There are no copyleft (GPL, LGPL, AGPL, MPL) or unknown licenses among the distributed dependencies.
Development-only tools (TypeScript, Vite, Vitest, ESLint, Testing Library, fake-indexeddb, Playwright) are not
distributed.

pdf-lib 1.17.1 has had no new release since 2022. It is feature-complete for this use (standard fonts, PNG and JPEG
images, simple vector drawing), has no known vulnerabilities (`npm audit` runs in CI) and is used only on data that
the application has validated first.

The check is automated: `npm run licenses` (run in CI) lists every production package and fails if a license is not
on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT, MIT-0, ISC, BSD-2-Clause,
BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense. It covers the web application and the
server workspace (96 production packages at v0.2.0, 98 at v0.7.0).

The PDF export uses the standard PDF fonts (Helvetica, Times, Courier), which are referenced by name and not
embedded, so no font license applies. The sample logo in `src/assets` was drawn for this project.

Last reviewed for v0.8.0 (no new dependencies).
