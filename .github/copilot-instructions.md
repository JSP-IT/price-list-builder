# Instructions for Copilot and other AI agents

Price List Builder is a browser application that makes professional price lists and exports them as PDF. React with Vite in
`src/`, a command-line tool in `cli/`, and an optional server in `server/` (Fastify, `node:sqlite`). All of it is TypeScript, and
all of it uses the same `src/domain`, `src/io` and `src/document`.

## Build and test

```bash
npm ci
npm run lint
npm run typecheck
npm test               # client, tool and server; one file: npx vitest run test/cli.test.ts
npm run build          # the page, the command-line tool and the server
npm run test:e2e       # local mode and the tool in Chromium (once: npx playwright install chromium)
npm run licenses       # licences of the production dependencies
```

[CONTRIBUTING.md](../CONTRIBUTING.md) has the rest. CI runs the same steps, `npm audit` and Docker smoke tests of both modes.

## Rules that stay

- **Works alone.** Price List Builder must work fully without a server, Business Suite or any other application.
  Every integration is optional, off until it is set, and hidden when it is off.
- **Operating modes.** Local (the default), Offline (local mode only), Server, Headless and Suite-integrated are supported;
  Isolated only as local mode. Do not add a sync engine, offline editing of the shared price lists or password sign-in without
  a decision of the maintainers in an issue. Local mode must keep working unchanged.
- **Local mode is a guarantee.** The page loads its own files, asks `api/config` for its mode and connects to nothing else.
  `e2e/local-mode.spec.ts` records every request. In the browser only `src/session.tsx`, `src/storage/remote.ts` and
  `src/components/SuiteBar.tsx` call the server, and only the app's own; `src/storage/sampleData.ts` reads the app's own logo.
- **The offline copy holds only the build's files.** The service worker is generated in `vite.config.ts` and lists them. It
  never answers or stores `/api/` or `/auth/`, and a browser that has used server mode never opens local mode when the server
  is away. `e2e/offline.spec.ts` covers this, and that a new version does not break an open page.
- **Outbound connections: one gate.** `isolation()` in `server/src/config.ts` refuses `ISOLATED_MODE=true` together with
  `OIDC_ISSUER`, and `server/src/app.ts` creates the sign-in client and
  `services/suite-bar.ts` only in server mode. A new
  client is created in the same place, its setting goes into `OUTBOUND` in `config.ts`, and
  `server/test/isolated.test.ts` covers it. Nothing connects out in local mode.
- **Content-Security-Policy.** `connect-src 'self'`, no inline scripts or styles. The policy is written in `nginx.conf`,
  `server/src/app.ts`, `index.html` and the README; `server/test/policy.test.ts` refuses a difference.
- **The command-line tool** (`cli/`) has no rules of its own: the backup check, CSV import, layout and PDF come from `src`, and
  the tests compare its PDF with the app's. No network, no graphical dependencies; exit codes 0, 1 and 2 keep their meaning, and
  its messages are in both languages (`cli/messages.ts`).
- **Data.** The app owns price lists, templates, the company details and logo printed on them, and VAT rates. No shared
  database and no two-way synchronization. Other apps read rows through the catalog and own their copies; a row's catalog id
  must stay the same when the list is edited.
- **Nothing else goes out.** No telemetry, analytics, update checks, CDNs or web fonts. No secrets, tokens or personal
  data in the log.
- **Sign-in and input.** Never weaken single sign-on. The server checks the role on every request and validates every change
  with the same code as a backup import (`src/io/backup.ts`).
- **Money** is whole cents (`src/domain/money.ts`), never floating-point numbers. The preview and the PDF come from the same
  layout (`src/document/layout.ts`).
- **Do not promise.** The README and the texts tell only what the code does; no integration is mentioned before it exists.
- **Dependencies and stored data.** No new dependency when plain code does it. Never edit a released migration.
- **User interface.** Every text is in both `src/i18n/en.ts` and `fi.ts`. Keep it usable with a keyboard and a screen
  reader, and check the light and the dark theme.

## In the same change

- Tests, and a line under *Unreleased* in `CHANGELOG.md` for the people who use the app.
- The README's *Operating Modes and Deployment Options* and *Integrations with other JSP-IT applications* when a mode, a
  setting or an integration changes.
- The suite's compatibility table and registry (`internal/modules` in
  [jsp-business-suite](https://github.com/JSP-IT/jsp-business-suite)), in a pull request there.

Commit messages are plain English sentences in the imperative, **without** `Co-authored-by` or AI attribution lines.

Common rules of the suite's applications: [new app checklist](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/new-app-checklist.md), [operating modes](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/operating-modes.md),
[data ownership](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/data-ownership.md), [integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md).
