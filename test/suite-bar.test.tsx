import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { SUITE_BAR_REFRESH_MS, SUITE_BAR_TIMEOUT_MS, badgeText, checkSuiteBar, loadSuiteBar, useSuiteBar } from '../src/components/SuiteBar';
import { defaultSettings, emptyCompany } from '../src/domain/defaults';

type Answer = { status?: number; body?: unknown };

const { language: _l, ...settings } = defaultSettings('en');
const data = () => ({ settings, company: emptyCompany(), templates: [], priceLists: [], versions: { settings: 1, company: 1, templates: {}, priceLists: {} } });
const status = (extra: Record<string, unknown> = {}) => ({
  user: { name: 'Anna Editor', email: 'anna@example.com', role: 'editor' },
  sso: { providerName: 'JSP-IT Business Suite' },
  suiteUrl: 'https://suite.example.test',
  ssoAuto: false,
  signedOut: false,
  suiteBar: true,
  ...extra,
});
const bar = (extra: Record<string, unknown> = {}) => ({
  unread: 3,
  unreadText: '3 unread',
  complete: true,
  panelUrl: 'https://suite.example.test/notifications',
  messages: [
    { id: 7, severity: 'warning', text: 'Maintenance on Friday at 18.', link: 'https://suite.example.test/news/7' },
    { id: 8, severity: 'info', text: 'New price list templates are available.', link: null },
  ],
  ...extra,
});

let calls: { method: string; url: string; headers: Record<string, string> }[] = [];

/** The app's server: the status and the data, and the suite bar as `suite` answers. */
function server(authStatus: unknown, suite: (method: string, url: string) => Answer | undefined) {
  calls = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, headers: { ...(init?.headers as Record<string, string>) } });
    let a: Answer | undefined;
    if (url === '/api/config') a = { body: { mode: 'server', providerName: 'JSP-IT Business Suite', suiteUrl: 'https://suite.example.test' } };
    else if (url === '/api/auth/status') a = { body: authStatus };
    else if (method === 'GET' && url === '/api/data') a = { body: data() };
    else a = suite(method, url);
    a ??= { status: 404, body: { error: 'not_found' } };
    return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

async function start(languages = ['en-GB']) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  const u = userEvent.setup();
  render(<App />);
  await screen.findByRole('navigation', { name: languages[0]?.startsWith('fi') ? 'Päävalikko' : 'Main navigation' });
  return u;
}

const barCalls = () => calls.filter((c) => c.url.startsWith('/api/suite-bar'));

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('suite bar in the app', () => {
  it('shows the bell with the count next to the link back, and the messages as banners', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { body: bar() } : undefined));
    await start();
    const bell = await screen.findByRole('link', { name: 'Notifications, 3 unread' });
    expect(bell).toHaveAttribute('href', 'https://suite.example.test/notifications');
    expect(bell).toHaveTextContent('3');
    expect(screen.getByRole('link', { name: 'Back to JSP-IT Business Suite' })).toBeInTheDocument();
    expect(screen.getByText('Warning:')).toBeInTheDocument();
    expect(screen.getByText('Notice:')).toBeInTheDocument();
    expect(screen.getByText(/Maintenance on Friday at 18\./)).toBeInTheDocument();
    const more = screen.getByRole('link', { name: /Read more/ });
    expect(more).toHaveAttribute('href', 'https://suite.example.test/news/7');
    expect(more).toHaveAttribute('target', '_blank');
    expect(more).toHaveAttribute('rel', 'noopener noreferrer');
    expect(barCalls()[0]?.headers['Accept-Language']).toBe('en');
  });

  it('dismisses a message with the CSRF header and moves focus to the main content', async () => {
    server(status(), (method, url) => {
      if (method === 'GET' && url === '/api/suite-bar') return { body: bar() };
      if (method === 'POST' && url === '/api/suite-bar/messages/7/dismiss') return { status: 204 };
      return undefined;
    });
    const u = await start();
    const banner = (await screen.findByText(/Maintenance on Friday/)).closest('.suite-banner') as HTMLElement;
    await u.click(within(banner).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Maintenance on Friday/)).not.toBeInTheDocument();
    expect(screen.getByText(/New price list templates/)).toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById('main'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/suite-bar/messages/7/dismiss')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.headers['X-Requested-With']).toBe('price-list-builder');
  });

  it('keeps the banner away when the dismissal fails', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { body: bar() } : { status: 502, body: {} }));
    const u = await start();
    const banner = (await screen.findByText(/Maintenance on Friday/)).closest('.suite-banner') as HTMLElement;
    await u.click(within(banner).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(screen.queryByText(/Maintenance on Friday/)).not.toBeInTheDocument();
  });

  it('shows Finnish texts and asks in Finnish', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { body: bar({ unread: 120, unreadText: '120 lukematonta' }) } : undefined));
    await start(['fi-FI']);
    const bell = await screen.findByRole('link', { name: 'Ilmoitukset, 120 lukematonta' });
    expect(bell).toHaveTextContent('99+');
    expect(screen.getByText('Varoitus:')).toBeInTheDocument();
    expect(screen.getByText('Tiedote:')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Lue lisää/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sulje' })).toHaveLength(2);
    expect(barCalls()[0]?.headers['Accept-Language']).toBe('fi');
  });

  it('shows a plain bell without a badge when nothing is unread', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { body: bar({ unread: 0, unreadText: '', messages: [] }) } : undefined));
    await start();
    const bell = await screen.findByRole('link', { name: 'Notifications' });
    expect(bell.textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
  });

  it('shows nothing when the server has no bar (204), and keeps the link back', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { status: 204 } : undefined));
    await start();
    await waitFor(() => expect(barCalls()).toHaveLength(1));
    expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to JSP-IT Business Suite' })).toBeInTheDocument();
  });

  it('shows nothing when the answer is not a usable bar', async () => {
    server(status(), (method, url) => (method === 'GET' && url === '/api/suite-bar' ? { body: bar({ panelUrl: 'javascript:alert(1)' }) } : undefined));
    await start();
    await waitFor(() => expect(barCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Maintenance/)).not.toBeInTheDocument();
  });

  it('does not ask for the bar when the server says it is off', async () => {
    server(status({ suiteBar: false }), () => ({ body: bar() }));
    await start();
    await new Promise((r) => setTimeout(r, 50));
    expect(barCalls()).toEqual([]);
    expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
  });
});

describe('useSuiteBar', () => {
  const answers = (...bodies: unknown[]) => {
    const fetch = vi.spyOn(window, 'fetch');
    // Plain objects rather than Responses: reading a Response body may wait on timers that are fake here.
    for (const body of bodies) fetch.mockResolvedValueOnce({ status: 200, json: async () => body } as Response);
    return fetch;
  };

  it('asks again every five minutes while visible and announces only a growing count', async () => {
    vi.useFakeTimers();
    const fetch = answers(bar({ unread: 1, unreadText: '1 unread' }), bar({ unread: 4, unreadText: '4 unread' }), bar({ unread: 2, unreadText: '2 unread' }));
    const { result } = renderHook(() => useSuiteBar(true, 'en'));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.bar?.unread).toBe(1);
    expect(result.current.announcement).toBe('');
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS));
    expect(result.current.bar?.unread).toBe(4);
    expect(result.current.announcement).toBe('4 unread');
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS));
    expect(result.current.bar?.unread).toBe(2);
    expect(result.current.announcement).toBe('4 unread');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not ask while the tab is hidden', async () => {
    vi.useFakeTimers();
    const fetch = answers(bar());
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useSuiteBar(true, 'en'));
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS * 2));
    expect(fetch).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it('asks nothing when not enabled', async () => {
    const fetch = vi.spyOn(window, 'fetch');
    const { result } = renderHook(() => useSuiteBar(false, 'en'));
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.bar).toBeNull();
    expect(result.current.messages).toEqual([]);
  });
});

describe('loadSuiteBar', () => {
  it('gives up after 3 seconds', async () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const pending = loadSuiteBar('en');
    await vi.advanceTimersByTimeAsync(SUITE_BAR_TIMEOUT_MS);
    await expect(pending).resolves.toBeNull();
  });

  it('is null on errors and other statuses', async () => {
    vi.spyOn(window, 'fetch').mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect(await loadSuiteBar('en')).toBeNull();
    expect(await loadSuiteBar('en')).toBeNull();
  });
});

describe('checkSuiteBar', () => {
  it('accepts a bar and drops unusable messages', () => {
    const checked = checkSuiteBar(
      bar({
        unreadText: 'x'.repeat(60),
        messages: [
          { id: 1, severity: 'warning', text: 'Ok', link: 'javascript:alert(1)' },
          { id: 0, severity: 'info', text: 'Bad id', link: null },
          { id: 2, severity: 'info', text: '   ', link: null },
          { id: 3, severity: 'other', text: 'Unknown severity', link: 'http://intranet.example.com/a' },
          'nonsense',
        ],
      }),
    );
    expect(checked?.unreadText).toHaveLength(40);
    expect(checked?.messages).toEqual([
      { id: 1, severity: 'warning', text: 'Ok', link: null },
      { id: 3, severity: 'info', text: 'Unknown severity', link: 'http://intranet.example.com/a' },
    ]);
  });

  it('keeps at most ten messages', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, severity: 'info', text: `Message ${i + 1}`, link: null }));
    expect(checkSuiteBar(bar({ messages: many }))?.messages).toHaveLength(10);
  });

  it('refuses answers that are not a bar', () => {
    expect(checkSuiteBar(null)).toBeNull();
    expect(checkSuiteBar([])).toBeNull();
    expect(checkSuiteBar(bar({ unread: -1 }))).toBeNull();
    expect(checkSuiteBar(bar({ unread: 1.5 }))).toBeNull();
    expect(checkSuiteBar(bar({ unreadText: 3 }))).toBeNull();
    expect(checkSuiteBar(bar({ panelUrl: 'ftp://suite.example.test' }))).toBeNull();
    expect(checkSuiteBar(bar({ panelUrl: 'not a url' }))).toBeNull();
  });

  it('writes 99+ above 99', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });
});
