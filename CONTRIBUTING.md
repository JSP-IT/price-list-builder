# Contributing

Thank you for helping to improve Price List Builder. Bug reports, translations, templates, documentation and code
are all welcome.

## Reporting issues

- Search the existing issues first.
- For bugs, describe what you did, what you expected and what happened, and include the version, browser and
  operating system. If a CSV file or backup does not import, attach a small file that shows the problem, with any
  real customer or price data removed.
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Development setup

Requirements: Node.js 24 or later and npm.

```bash
npm ci
npm run dev    # http://localhost:5173 (local mode)
```

The optional server is the npm workspace in `server/` (Fastify, `node:sqlite`, openid-client). It shares the data
model and the backup validation in `src/domain` and `src/io` with the web page; see "Development" in the README for
running it in server mode.

## Before you open a pull request

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # once
npm run test:e2e
```

`npm test` runs the tests of the web page, the command-line tool and the server (`server/test`). CI runs the same steps, plus
a dependency licence check, `npm audit`, a check that the build has no inline scripts or styles, and Docker smoke tests in local
and server mode and of the command-line tool.

The lasting rules of the application, for people and AI agents alike, are in
[.github/copilot-instructions.md](.github/copilot-instructions.md); [AGENTS.md](AGENTS.md) points there.

## Guidelines

- **Small, focused pull requests** with a clear description of the change and why it is needed.
- **Tests:** add or update tests with every behaviour change. Money, VAT, CSV, backup and layout changes need unit
  tests in `test/`; user interface changes need a test in `test/app.test.tsx` (or `test/server-mode.test.tsx` for
  roles and server mode) when they change a workflow. `e2e/` checks in a real browser that local mode connects nowhere and that
  the command-line tool makes the same PDF as the app. Server changes need tests in `server/test`.
- **Money:** amounts are integers in cents. Never use floating-point arithmetic for prices; use the functions in
  `src/domain/money.ts`.
- **Command-line tool:** `cli/` has no rules of its own; the backup check, the CSV import and the PDF come from `src`. Its options,
  exit codes and messages (`cli/messages.ts`, both languages) are used by people's scripts: do not change their meaning.
- **Data model:** a change to stored data needs a backup format version, a migration in `src/storage/db.ts` and
  validation in `src/io/backup.ts` (which the server uses too), and, if the server's tables change, a migration in
  `server/src/db/migrations.ts`.
- **Security:** never insert raw HTML (ESLint refuses `dangerouslySetInnerHTML` and `innerHTML`), never add inline
  scripts or styles (the Content-Security-Policy refuses them), change the policy in every place where it is written (a
  test compares them), and do not add network requests to anything but the
  app's own server: in local mode the application must work without any server or external service.
- **Translations:** every text is in `src/i18n/en.ts` and `src/i18n/fi.ts`; TypeScript checks that both have the
  same keys. Texts printed in documents are in `src/document/labels.ts`.
- **Accessibility:** controls need visible labels or `aria-label`s, keyboard access and visible focus.
- **Dependencies:** only add a dependency when it is clearly needed. Its licence must be on the allow list in
  `scripts/check-licenses.mjs`.
- **Screenshots:** when the user interface changes visibly, update them with `scripts/screenshots.mjs`. One run
  takes the English set into `docs/screenshots/` and the Finnish set into `docs/screenshots/fi/` with the same file
  names; see the script's header for how to run it.

## Commit messages

Use the imperative mood and explain why, for example “Keep category headings with their first row”.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
