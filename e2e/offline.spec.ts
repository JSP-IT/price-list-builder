// Offline use of local mode, in a real browser with a profile on the disk: the browser is closed and started again while
// the server is down. Also what the browser keeps in server mode: never anything of the shared price lists.
import { spawnSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, expect, test, type Page, type TestInfo } from '@playwright/test';
import { person, startProvider, type FakeProvider } from '../server/test/oidc-provider.ts';
import { freePort, otherSystem, startApp } from './app-server';
import { serveStatic, watchRequests } from './static-site';

/** Starts the browser with the test's own profile, as after the computer has been restarted. */
async function startBrowser(testInfo: TestInfo) {
  const { channel, locale, timezoneId } = testInfo.project.use;
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), { channel, locale, timezoneId });
  return { context, page: context.pages()[0] ?? (await context.newPage()) };
}

/** What a file that the person saves from the page contains. */
async function saved(page: Page, name: string) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name }).click();
  return readFileSync(await (await downloading).path());
}

const preview = (page: Page) => page.getByRole('complementary', { name: 'Preview' });
const savedHere = (page: Page) => expect(page.locator('.save-status')).toHaveText('Saved on this device');

/** Adds a row with a price to the end of the price list's first category. */
async function addRow(page: Page, name: string, price: string) {
  const category = page.locator('.category-card').first();
  const rows = category.getByTestId('row-editor');
  const count = await rows.count();
  await category.getByRole('button', { name: 'Add row' }).click();
  await expect(rows).toHaveCount(count + 1);
  await rows.last().getByLabel('Product or service').fill(name);
  await rows.last().getByLabel('Price including VAT').fill(price);
  await expect(preview(page).getByText(name)).toBeVisible();
}

/** Waits until the browser has all the files of a version. */
const readyOffline = (page: Page) => page.evaluate(async () => void (await navigator.serviceWorker.ready));

/** Everything in the browser's caches: the cache, the path and the content. */
const cached = (page: Page) =>
  page.evaluate(async () => {
    const all: { name: string; path: string; content: string }[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        all.push({ name, path: new URL(request.url).pathname, content: await (await cache.match(request))!.text() });
      }
    }
    return all;
  });

/** The files of the build as the browser asks for them. */
const buildFiles = () =>
  readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replace(/\\/g, '/').slice('dist'.length))
    .filter((path) => path !== '/api/config' && path !== '/sw.js')
    .map((path) => (path === '/index.html' ? '/' : path))
    .sort();

test('an isolated installation in local mode: price lists open, change and export without a network, also after the browser was closed', async () => {
  test.slow();
  const testInfo = test.info();
  const port = await freePort();
  const other = await otherSystem();
  const elsewhere = `http://127.0.0.1:${other.port}`;
  // Settings of connections that an isolated server must leave alone.
  const settings = { ISOLATED_MODE: 'true', SUITE_URL: elsewhere, SUITE_INTERNAL_URL: elsewhere };
  let app = await startApp(port, settings);
  let { context, page } = await startBrowser(testInfo);
  let forbidden = await watchRequests(context, app.origin);

  // The first visit, with a connection.
  await page.goto(app.origin);
  await page.getByRole('button', { name: 'Load sample price lists' }).click();
  await expect(page.getByRole('link', { name: /^Cleaning services/ })).toBeVisible();
  await savedHere(page);
  await readyOffline(page);
  expect(forbidden).toEqual([]);

  // No server, no network and a new browser.
  await context.close();
  await app.stop();
  ({ context, page } = await startBrowser(testInfo));
  forbidden = await watchRequests(context, app.origin);
  await context.setOffline(true);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(app.origin);
  await page.getByRole('link', { name: /^Cleaning services/ }).click();
  await expect(preview(page).getByText('Regular cleaning', { exact: true })).toBeVisible();
  await page.getByLabel('Price including VAT').first().fill('62.75');
  await expect(preview(page).getByText('€62.75')).toBeVisible();
  await addRow(page, 'Carpet washing', '49.90');

  // Files out, with the company's logo in the PDF. The part of the application that makes the PDF is loaded now for the
  // first time.
  const pdf = await saved(page, 'Export PDF');
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1')).toContain('/Subtype /Image');
  const csv = (await saved(page, 'Export CSV')).toString();
  expect(csv).toContain('Carpet washing');
  expect(csv).toContain('62.75');

  // A backup, a change after it, and the backup restored.
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await savedHere(page);
  await nav.getByRole('link', { name: 'Settings' }).click();
  const backup = await saved(page, 'Export backup (JSON)');
  await nav.getByRole('link', { name: 'Price lists' }).click();
  await page.getByRole('link', { name: /^Cleaning services/ }).click();
  await page.getByRole('button', { name: 'Delete row Carpet washing' }).click();
  await expect(preview(page).getByText('Carpet washing')).toHaveCount(0);
  await nav.getByRole('link', { name: 'Settings' }).click();
  await page.getByTestId('backup-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
  await page.getByRole('dialog').getByRole('button', { name: 'Replace data' }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();
  await savedHere(page);

  // The changes made offline are there after closing the browser once more, and when the server is back.
  const expectChanges = async () => {
    await page.getByRole('link', { name: /^Cleaning services/ }).click();
    await expect(preview(page).getByText('Carpet washing')).toBeVisible();
    await expect(preview(page).getByText('€62.75')).toBeVisible();
  };
  await context.close();
  ({ context, page } = await startBrowser(testInfo));
  await page.goto(app.origin);
  await expectChanges();
  app = await startApp(port, settings);
  await page.goto(`${app.origin}/#/`);
  await page.reload();
  await expectChanges();

  expect(errors).toEqual([]);
  expect(forbidden).toEqual([]);
  expect(other.requests).toEqual([]);
  await context.close();
  await app.stop();
  await other.close();
});

/** Builds the application again as a later version: other files with other names. The page tells its version. */
function buildVersion(version: number, dir: string) {
  const script = `
    import { build } from 'vite';
    await build({
      logLevel: 'error',
      build: { outDir: ${JSON.stringify(dir)}, emptyOutDir: true },
      plugins: [{
        name: 'version',
        transform: (code, id) => (id.endsWith('/src/main.tsx') ? code + '\\ndocument.documentElement.dataset.version = "${version}";' : undefined),
      }],
    });`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8' });
  expect(run.status, run.stderr).toBe(0);
  return dir;
}

const pdfPart = (dir: string) => readdirSync(resolve(dir, 'assets')).find((name) => /^pdf-.*\.js$/.test(name))!;
const versionOf = (dir: string) => /'([0-9a-f]{16})'/.exec(readFileSync(resolve(dir, 'sw.js'), 'utf8'))![1]!;
/** The versions whose files the browser keeps, the oldest first. */
const keptVersions = (page: Page) => page.evaluate(async () => (await caches.keys()).map((name) => name.split(' ').pop()));
/** Asks for a new version, and waits until it has either taken over from the old one or been given up. */
async function updateNow(page: Page) {
  await page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update().catch(() => undefined)));
  const settled = () =>
    page.evaluate(async () => {
      const { installing, waiting, active } = await navigator.serviceWorker.ready;
      return !installing && !waiting && active?.state === 'activated';
    });
  await expect.poll(settled).toBe(true);
}

test('a new version replaces the old one without disturbing an open page or the price lists', async () => {
  test.slow();
  const testInfo = test.info();
  const first = resolve('dist');
  const second = buildVersion(2, testInfo.outputPath('v2'));
  const third = buildVersion(3, testInfo.outputPath('v3'));
  const incomplete = testInfo.outputPath('v3-incomplete');
  cpSync(third, incomplete, { recursive: true });
  rmSync(resolve(incomplete, 'assets', pdfPart(incomplete)));
  expect(new Set([first, second, third].map(versionOf)).size).toBe(3);
  expect(pdfPart(second)).not.toBe(pdfPart(first));

  let site = await serveStatic(first, await freePort());
  const { context, page } = await startBrowser(testInfo);
  const move = async (dir: string | null) => {
    await site.close();
    if (dir) site = await serveStatic(dir, Number(new URL(site.origin).port));
  };
  await page.goto(site.origin);
  await page.getByRole('button', { name: 'Load sample price lists' }).click();
  await page.getByRole('link', { name: /^Cleaning services/ }).click();
  await readyOffline(page);
  await expect.poll(() => keptVersions(page)).toEqual([versionOf(first)]);

  // The new version arrives while a person is working on a price list. The open page stays as it is, and its PDF export still works,
  // although the server no longer has that part of the old version.
  await addRow(page, 'Carpet washing', '49.90');
  await move(second);
  await updateNow(page);
  await addRow(page, 'Oven cleaning', '35.00');
  await savedHere(page);
  expect((await saved(page, 'Export PDF')).subarray(0, 5).toString()).toBe('%PDF-');
  expect(await keptVersions(page)).toEqual([versionOf(first), versionOf(second)]);
  await expect(page.locator('html')).not.toHaveAttribute('data-version');

  // The next opening is the new version, with the same price lists, and it works offline too.
  const expectVersion = async (version: string) => {
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-version', version);
    await expect(preview(page).getByText('Carpet washing')).toBeVisible();
    await expect(preview(page).getByText('Oven cleaning')).toBeVisible();
  };
  await expectVersion('2');
  await move(null);
  await expectVersion('2');

  // A version that did not arrive as a whole is not taken into use.
  await move(incomplete);
  await updateNow(page);
  expect(await keptVersions(page)).toEqual([versionOf(first), versionOf(second)]);
  await move(null);
  await expectVersion('2');

  // When it does, only it and the version before it are kept.
  await move(third);
  await updateNow(page);
  expect(await keptVersions(page)).toEqual([versionOf(second), versionOf(third)]);
  await move(null);
  await expectVersion('3');
  await context.close();
});

test('in server mode the browser stores no shared record, and shows none without the server', async () => {
  test.slow();
  const testInfo = test.info();
  const SECRET = 'Confidential shared price list';
  const provider = await startProvider();
  const port = await freePort();
  const settings = {
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_SECRET: 'test-secret',
    PUBLIC_URL: `http://127.0.0.1:${port}`,
    DATABASE_PATH: testInfo.outputPath('shared.db'),
  };
  let app = await startApp(port, settings);
  let { context, page } = await startBrowser(testInfo);
  await context.addCookies([await signIn(app.origin, provider)]);
  await page.goto(app.origin);
  await page.getByRole('button', { name: 'New price list' }).first().click();
  await page.getByLabel('Price list name').fill(SECRET);
  await expect(page.locator('.save-status')).toHaveText('Saved on the server');
  await readyOffline(page);
  // Once more, now through the service worker.
  await page.goto(app.origin);
  await expect(page.locator('main')).toContainText(SECRET);
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  /** The browser has the files of the build and the person's own settings; nothing of the price lists. */
  const expectNothingShared = async () => {
    const files = await cached(page);
    expect(files.map((f) => f.path).sort()).toEqual(buildFiles());
    expect(files.filter((f) => f.content.includes(SECRET))).toEqual([]);
    expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(SECRET);
  };
  await expectNothingShared();

  // Without the server the page opens, but it says so instead of showing the shared price lists or empty local ones.
  await context.close();
  await app.stop();
  ({ context, page } = await startBrowser(testInfo));
  await page.goto(app.origin);
  await expect(page.getByText('The server did not answer. Try again in a moment.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(SECRET);
  await expect(page.getByRole('button', { name: 'New price list' })).toHaveCount(0);
  for (const path of ['/api/data', '/api/backup', '/api/auth/status', '/api/config']) {
    expect(await page.evaluate((p) => fetch(p).then(() => 'answered', () => 'failed'), path), path).toBe('failed');
  }
  await expectNothingShared();
  // Sign-in is the server's: the stored page never stands in for it.
  await expect(page.goto(`${app.origin}/auth/oidc/login`)).rejects.toThrow(/ERR_CONNECTION_REFUSED/);

  // The server is back, but the session is not: the stored page gives no way around the sign-in.
  app = await startApp(port, settings);
  await context.clearCookies();
  const answers: number[] = [];
  page.on('response', (r) => r.url().includes('/api/data') && answers.push(r.status()));
  await page.route('**/auth/oidc/login*', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'The sign-in page' }));
  await page.goto(app.origin);
  await expect(page.getByText('The sign-in page')).toBeVisible();
  expect(answers).toEqual([]);
  expect((await fetch(`${app.origin}/api/data`)).status).toBe(401);

  await context.close();
  await app.stop();
  await provider.close();
});

/** Signs an editor in through the stand-in provider, as the browser would, and returns the session's cookie. */
async function signIn(origin: string, provider: FakeProvider) {
  const start = await fetch(`${origin}/auth/oidc/login?next=/`, { redirect: 'manual' });
  const query = new URL(start.headers.get('location')!).searchParams;
  const claims = { ...person('sub-editor', 'editor@example.com', 'price-list-builder', 'editor'), nonce: query.get('nonce') };
  provider.expectCode('code-1', await provider.sign(claims), query.get('code_challenge')!);
  const callback = await fetch(`${origin}/auth/oidc/callback?code=code-1&state=${encodeURIComponent(query.get('state')!)}`, {
    redirect: 'manual',
    headers: { cookie: start.headers.getSetCookie()[0]!.split(';')[0]! },
  });
  const [name, value] = callback.headers.getSetCookie().find((c) => /^\w+_session=./.test(c))!.split(';')[0]!.split('=') as [string, string];
  return { name, value, url: origin, httpOnly: true, sameSite: 'Strict' as const };
}
