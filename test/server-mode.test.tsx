import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { defaultSettings, emptyCompany, newPriceList } from '../src/domain/defaults';
import type { PriceList, SharedSettings } from '../src/domain/types';
import { browser, detectServerMode, type Role } from '../src/session';
import { Database } from '../src/storage/db';
import { AppStore } from '../src/storage/store';

type Answer = { status?: number; body?: unknown };

const { language: _l, ...shared } = defaultSettings('en');
const settings: SharedSettings = shared;
const list: PriceList = {
  ...newPriceList({ ...settings, language: 'en' }, 'Cleaning services', 'en'),
  categories: [{ id: 'c1', name: 'Windows', description: '', rows: [{ id: 'r1', name: 'Window cleaning', description: '', unit: 'pcs', price: 1250, vatRateId: settings.defaultVatRateId, fromPrice: false }] }],
};
const user = (role: Role) => ({ name: `Anna ${role}`, email: 'anna@example.com', role });
const status = (role: Role | null, extra: Record<string, unknown> = {}) => ({
  user: role ? user(role) : null,
  sso: { providerName: 'Business Suite' },
  suiteUrl: 'https://suite.example.test',
  ssoAuto: false,
  signedOut: false,
  ...extra,
});
const data = () => ({
  settings,
  company: { ...emptyCompany(), name: 'Shared Company Ltd' },
  templates: [],
  priceLists: [list],
  versions: { settings: 1, company: 1, templates: {}, priceLists: { [list.id]: 1 } },
});

let calls: { method: string; url: string; body: unknown }[] = [];

/** A server in server mode: answers by method and address. */
function server(answer: (method: string, url: string) => Answer | undefined) {
  calls = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const a = (url === '/api/config' ? { body: { mode: 'server', providerName: 'Business Suite', suiteUrl: 'https://suite.example.test' } } : answer(method, url)) ?? {
      status: 404,
      body: { error: 'not_found' },
    };
    return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const signedIn = (role: Role, more: (method: string, url: string) => Answer | undefined = () => undefined) =>
  server((method, url) => {
    if (url === '/api/auth/status') return { body: status(role) };
    if (method === 'GET' && url === '/api/data') return { body: data() };
    return more(method, url);
  });

async function start() {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
  const u = userEvent.setup();
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main navigation' });
  return u;
}

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
});

describe('server mode', () => {
  it('goes straight to single sign-on and comes back to the page the person wanted', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    window.location.hash = '#/lists/abc';
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null, { ssoAuto: true }) } : undefined));
    render(<App />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/auth/oidc/login?next=${encodeURIComponent('/#/lists/abc')}`));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/data')).toBe(false);
  });

  it('shows the notice after signing out, and waits within the loop guard', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null, { signedOut: true }) } : undefined));
    const { unmount } = render(<App />);
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in with Business Suite' })).toHaveAttribute('href', '/auth/oidc/login?next=%2F');
    unmount();
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null) } : undefined));
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Sign in with Business Suite' })).toBeInTheDocument();
    expect(screen.queryByText('You have signed out.')).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens and closes the menu of narrow screens', async () => {
    signedIn('viewer');
    const u = await start();
    const button = screen.getByRole('button', { name: 'Menu' });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(button).toHaveAttribute('aria-controls', nav.id);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await u.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveClass('open');
    await u.tab();
    await u.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    // Choosing a page closes it too.
    await u.click(button);
    await u.click(within(nav).getByRole('link', { name: 'Settings' }));
    expect(nav).not.toHaveClass('open');
  });

  it('shows viewers a read-only app', async () => {
    signedIn('viewer');
    const u = await start();
    expect(screen.getByText('You can view; ask your administrator for edit rights.')).toBeInTheDocument();
    expect(screen.getByText('Signed in as Anna viewer (viewer)')).toBeInTheDocument();
    // The link back to the suite is the first thing of the header, before the menu button and the app's name, and only there.
    const suiteLink = screen.getByRole('link', { name: 'Business Suite' });
    expect(suiteLink).toHaveAttribute('href', 'https://suite.example.test/');
    expect(suiteLink.parentElement!.firstElementChild).toBe(suiteLink);
    expect(suiteLink.nextElementSibling).toBe(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByText('Saved on the server')).toBeInTheDocument();
    // Lists: no creating, duplicating or deleting, but PDF export.
    expect(screen.queryByRole('button', { name: 'New price list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New from CSV' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete Cleaning services/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Cleaning services as PDF' })).toBeEnabled();
    // The editor shows every field, disabled.
    await u.click(screen.getByRole('link', { name: /^Cleaning services/ }));
    expect(await screen.findByLabelText('Price list name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Heading')).toBeDisabled();
    expect(screen.getByDisplayValue('Window cleaning')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add category' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import CSV' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled();
    // Company details and settings.
    await u.click(screen.getByRole('link', { name: 'Company' }));
    expect(await screen.findByDisplayValue('Shared Company Ltd')).toBeDisabled();
    expect(screen.queryByTestId('logo-file')).not.toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Export backup (JSON)' })).toBeEnabled();
    expect(screen.queryByText('Import a backup (replaces the shared data)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete all data' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load sample price lists' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Currency for new price lists')).toBeDisabled();
    // The language is personal: a viewer may change it, and nothing is sent to the server.
    await u.selectOptions(screen.getByLabelText('Language', { selector: '#app-language' }), 'fi');
    expect(await screen.findByRole('heading', { level: 1, name: 'Asetukset' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 400));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('lets editors change price lists but not the shared settings', async () => {
    signedIn('editor', (method) => (method === 'PUT' ? { body: { version: 2 } } : undefined));
    const u = await start();
    expect(screen.queryByText('You can view; ask your administrator for edit rights.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New price list' })).toBeEnabled();
    await u.click(screen.getByRole('link', { name: /^Cleaning services/ }));
    const heading = await screen.findByLabelText('Heading');
    await u.clear(heading);
    await u.type(heading, 'Our prices');
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.filter((c) => c.method === 'PUT').at(-1)!;
    expect(put.url).toBe(`/api/priceLists/${list.id}`);
    expect(put.body).toMatchObject({ version: 1, data: { title: 'Our prices' } });
    await u.click(screen.getByRole('link', { name: 'Company' }));
    expect(await screen.findByText('The company details are shared by everyone. Only administrators can change them.')).toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Load sample price lists' })).toBeInTheDocument();
    expect(screen.queryByText('Import a backup (replaces the shared data)')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Currency for new price lists')).toBeDisabled();
  });

  it('lets administrators import a backup that replaces the shared data', async () => {
    signedIn('admin');
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByText('Import a backup (replaces the shared data)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete all data' })).toBeInTheDocument();
    expect(screen.getByLabelText('Currency for new price lists')).toBeEnabled();
    expect(screen.queryByText('These settings are shared by everyone. Only administrators can change them.')).not.toBeInTheDocument();
  });

  it('shows the latest version when someone else changed the same price list', async () => {
    const theirs = { ...list, title: 'Their heading' };
    signedIn('editor', (method) => (method === 'PUT' ? { status: 409, body: { error: 'conflict', current: { data: theirs, version: 2 } } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('link', { name: /^Cleaning services/ }));
    const heading = await screen.findByLabelText('Heading');
    await u.type(heading, '!');
    expect(await screen.findByText('Someone else changed this; showing the latest version.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Heading')).toHaveValue('Their heading'));
  });

  it('explains when the session has ended and keeps the change visible', async () => {
    signedIn('editor', (method) => (method === 'PUT' ? { status: 401, body: { error: 'unauthenticated' } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('link', { name: /^Cleaning services/ }));
    const heading = await screen.findByLabelText('Heading');
    await u.clear(heading);
    await u.type(heading, 'Not saved yet');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your session has ended, so your latest changes are not saved.');
    expect(within(alert).getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', expect.stringMatching(/^\/auth\/oidc\/login\?next=/));
    expect(screen.getByLabelText('Heading')).toHaveValue('Not saved yet');
  });

  it('signs out at the provider', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    signedIn('viewer', (method, url) => (method === 'POST' && url === '/api/auth/logout' ? { body: { ok: true, logoutUrl: 'https://auth.example.test/logout?id_token_hint=x' } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://auth.example.test/logout?id_token_hint=x'));
  });

  it('says so when the server does not answer', async () => {
    server((_m, url) => (url === '/api/auth/status' ? { status: 502, body: {} } : undefined));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'The price lists cannot be loaded' })).toBeInTheDocument();
  });

  it('never opens empty local price lists when this browser has used the server and it cannot be reached', async () => {
    signedIn('editor');
    expect(await detectServerMode()).toMatchObject({ mode: 'server' });
    const open = vi.fn();
    const fetching = vi.spyOn(window, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<App open={open} />);
    expect(await screen.findByRole('heading', { name: 'The price lists cannot be loaded' })).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
    fetching.mockResolvedValue(new Response('', { status: 503 }));
    await expect(detectServerMode()).rejects.toThrow();
    // The site has been changed to local mode: from then on it opens offline too.
    fetching.mockResolvedValue(new Response('{"mode":"local"}'));
    expect(await detectServerMode()).toBeNull();
    fetching.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await detectServerMode()).toBeNull();
  });
});

describe('local mode', () => {
  it('is used when the site has no server (404) and works as before', async () => {
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response('Not found', { status: 404 }));
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    const factory = new IDBFactory();
    render(<App open={async (language) => AppStore.open(language, await Database.open('local', factory), 5)} />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(screen.getByText('Saved on this device')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New price list' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByText('You can view; ask your administrator for edit rights.')).not.toBeInTheDocument();
  });
});
