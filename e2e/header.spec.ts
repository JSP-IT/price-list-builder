// The header in server mode, where it is fullest: the link to the suite, the menu, the bell and the signed-in person. The
// browser answers the server's API itself, so this needs no single sign-on provider.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { serveStatic } from './static-site';

const SUITE = 'https://suite.example.com';
const { settings, company, templates, priceLists } = JSON.parse(readFileSync(new URL('../samples/sample-backup.json', import.meta.url), 'utf8'));
const { language: _language, ...shared } = settings;
const versions = (list: { id: string }[]) => Object.fromEntries(list.map((r) => [r.id, 1]));
const DATA = { settings: shared, company, templates, priceLists, versions: { settings: 1, company: 1, templates: versions(templates), priceLists: versions(priceLists) } };
const user = { name: 'Suite Admin', email: 'admin@example.com', role: 'admin' };

let site: Awaited<ReturnType<typeof serveStatic>>;

test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** The app as an administrator sees it, with 120 unread notifications. */
async function open(context: BrowserContext): Promise<Page> {
  const answers: Record<string, unknown> = {
    '/api/config': { mode: 'server', providerName: 'Example SSO', suiteUrl: SUITE },
    '/api/auth/status': { user, sso: { providerName: 'Example SSO' }, suiteUrl: SUITE, suiteBar: true, ssoAuto: true, signedOut: false },
    '/api/data': DATA,
    '/api/suite-bar': { unread: 120, unreadText: '120 unread', complete: true, panelUrl: `${SUITE}/notifications`, messages: [] },
  };
  await context.route('**/api/**', (route) => {
    const body = answers[new URL(route.request().url()).pathname];
    return body ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }) : route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  await page.goto(`${site.origin}/`);
  return page;
}

/**
 * What is wrong with the header at the page's width: a part that is cut or outside the screen, two parts on top of each
 * other, more rows than two and the thin one of the link to the suite, or a page that scrolls sideways.
 */
const headerProblems = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const shown = (e: HTMLElement) => e.checkVisibility() && e.getBoundingClientRect().width > 2;
    const name = (e: HTMLElement) => `"${(e.textContent || e.getAttribute('aria-label') || e.className).trim()}"`;
    const items = [...document.querySelectorAll<HTMLElement>('header a, header button, header select, header .save-status, header .user-name, header .suite-bell-badge')].filter(shown);
    items.forEach((item, i) => {
      const a = item.getBoundingClientRect();
      if (a.left < 0 || a.right > innerWidth + 1) problems.push(`${name(item)} is outside the screen`);
      if (item.scrollWidth > item.clientWidth + 6 && !item.matches('.suite-bell')) problems.push(`${name(item)} is cut`);
      for (const other of items.slice(i + 1)) {
        if (item.contains(other)) continue;
        const b = other.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.push(`${name(item)} is on top of ${name(other)}`);
      }
    });
    const height = document.querySelector('header')!.getBoundingClientRect().height;
    if (height > 110) problems.push(`the header is ${height} px high`);
    if (document.documentElement.scrollWidth > innerWidth) problems.push(`the page is ${document.documentElement.scrollWidth} px wide`);
    return problems;
  });

const WIDTHS = [320, 360, 390, 480, 560, 640, 700, 768, 820, 900, 1024, 1100, 1200, 1280, 1366, 1500, 1680, 1920];

for (const [locale, name] of [['fi-FI', 'Hinnastotyökalu'], ['en-GB', 'Price List Builder']] as const) {
  test(`the header fits at every width for an administrator, the link to the suite first (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    const page = await open(context);
    await expect(page.locator('.suite-bell-badge')).toHaveText('99+');
    const problems: Record<number, string[]> = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const found = await headerProblems(page);
      if (found.length) problems[width] = found;
      // Visible at every width without opening a menu, before the app's name.
      const link = page.getByRole('link', { name: 'Business Suite', exact: true });
      await expect(link).toBeVisible();
      const [suite, brand] = [await link.boundingBox(), await page.getByRole('link', { name, exact: true }).boundingBox()];
      // On the same row, or on a thin row of its own above it.
      expect(suite!.x + suite!.width < brand!.x || suite!.y + suite!.height <= brand!.y, `${width} px`).toBe(true);
      expect(suite!.height, `${width} px`).toBeGreaterThanOrEqual(24);
      await expect(link).toHaveText('Business Suite');
      if (process.env.HEADER_PICTURES) await page.screenshot({ path: `${process.env.HEADER_PICTURES}/${locale}-${width}.png`, clip: { x: 0, y: 0, width, height: 200 } });
    }
    expect(problems).toEqual({});
    await context.close();
  });
}

for (const locale of ['fi-FI', 'en-GB']) {
  test(`no page is wider than the screen (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    const page = await open(context);
    const tooWide: string[] = [];
    for (const path of ['/', '/templates', '/company', '/settings']) {
      await page.goto(`${site.origin}/#${path}`);
      await expect(page.locator(`header nav a[href="#${path}"]`)).toHaveAttribute('aria-current', 'page');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 800 });
        const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (pageWidth > width) tooWide.push(`${path} is ${pageWidth} px wide at ${width} px`);
      }
    }
    expect(tooWide).toEqual([]);
    await context.close();
  });
}

test('on a phone the menu is behind a button, with the keyboard too', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const page = await open(context);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  await expect(nav).toBeHidden();
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link')).toHaveCount(4);
  for (const link of await nav.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(nav).toBeHidden();
  await context.close();
});
