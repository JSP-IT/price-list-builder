# Dependency license review

Price List Builder is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
dependencies that are bundled into the application were reviewed.

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | 11 (react, react-dom, pdf-lib, @pdf-lib/standard-fonts, @pdf-lib/upng, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @dnd-kit/accessibility, and the type packages @types/react and csstype) | Yes |
| ISC | 1 (lucide-react) | Yes (permissive, MIT-equivalent) |
| MIT AND Zlib | 1 (pako, used by pdf-lib for compression) | Yes (both permissive; keep the notices) |
| 0BSD | 2 (two versions of tslib) | Yes (public-domain equivalent) |

There are no copyleft (GPL, LGPL, AGPL, MPL) or unknown licenses among the distributed dependencies.
Development-only tools (TypeScript, Vite, Vitest, ESLint, Testing Library, fake-indexeddb, Playwright) are not
distributed.

pdf-lib 1.17.1 has had no new release since 2022. It is feature-complete for this use (standard fonts, PNG and JPEG
images, simple vector drawing), has no known vulnerabilities (`npm audit` runs in CI) and is used only on data that
the application has validated first.

The check is automated: `npm run licenses` (run in CI) lists every production package and fails if a license is not
on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT, MIT-0, ISC, BSD-2-Clause,
BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense.

The PDF export uses the standard PDF fonts (Helvetica, Times, Courier), which are referenced by name and not
embedded, so no font license applies. The sample logo in `src/assets` was drawn for this project.

Last reviewed for v0.1.0.
