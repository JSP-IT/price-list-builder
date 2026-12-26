// The suite bar of JSP-IT Business Suite: the person's number of unread notifications and the administrators' messages,
// from the dashboard's GET /api/suite-bar, asked by this server with the person's own access token (integration
// contract version 1, "Suite bar"). The web client asks this app's own routes; the token never reaches the browser.
//
// The dashboard's answer is untrusted input: its shape, types and lengths are checked, text is cleaned of control
// characters (the web client shows it escaped, as all text), and only http(s) addresses are passed on as links.
import { sessionKey } from '../auth/sessions.ts';
import type { SessionTokens, TokenLog } from '../auth/tokens.ts';
import { readLang } from '../auth/messages.ts';
import type { Language } from '../shared.ts';

/** Time limit of one call to the dashboard for the bar. */
export const BAR_TIMEOUT_MS = 3_000;
/** How long an answer is kept per session and language, so that a busy page does not hammer the dashboard. */
export const BAR_CACHE_MS = 60_000;
/** At most this many messages are shown. */
export const MAX_MESSAGES = 10;
/** Kept answers are pruned when there are more than this many. */
const MAX_CACHED = 5_000;
/** At most this many bytes in the dashboard's answer. */
const MAX_ANSWER_BYTES = 256 * 1024;

export interface BarMessage {
  id: number;
  severity: 'info' | 'warning';
  text: string;
  link: string | null;
}

/** What the web client gets: checked and cleaned from the dashboard's answer. */
export interface Bar {
  unread: number;
  unreadText: string;
  complete: boolean;
  panelUrl: string;
  messages: BarMessage[];
  /** The language the person has chosen in the suite; missing when they have not, or the dashboard is older. */
  language?: Language;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether a character is a control character (C0, DEL, C1) or a line or paragraph separator. */
function isControl(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
}

/** Plain text of 1..max characters: control characters become spaces, surrounding white space goes. Else ''. */
export function plainText(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max * 2) return '';
  const clean = Array.from(value, (ch) => (isControl(ch) ? ' ' : ch))
    .join('')
    .replace(/ {2,}/g, ' ')
    .trim();
  return clean.length <= max ? clean : '';
}

/** An absolute http(s) address, or null. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The app's own words for the count, when the dashboard's are missing or unusable. */
export function unreadWords(unread: number, lang: Language): string {
  return lang === 'fi' ? `${unread} lukematonta` : `${unread} unread`;
}

/** Whether an address is the dashboard's public address `suiteUrl` or a page under it. */
function underSuite(url: string, suiteUrl: string): boolean {
  const base = suiteUrl.replace(/\/+$/, '');
  return url === base || ['/', '?', '#'].some((c) => url.startsWith(`${base}${c}`));
}

/**
 * Checks the dashboard's answer; null when it is not a usable bar (wrong contract or count). Messages and fields that
 * are not valid are dropped; `panelUrl` is used only under the dashboard's public address `suiteUrl`.
 */
export function parseBar(body: unknown, suiteUrl: string, lang: Language): Bar | null {
  if (!isRecord(body) || body.contract !== 1) return null;
  const unread = body.unread;
  if (typeof unread !== 'number' || !Number.isSafeInteger(unread) || unread < 0) return null;
  const panel = safeLink(body.panelUrl);
  const panelUrl = panel && underSuite(panel, suiteUrl) ? panel : `${suiteUrl}/notifications`;
  const messages: BarMessage[] = [];
  const seen = new Set<number>();
  for (const m of Array.isArray(body.messages) ? body.messages.slice(0, 50) : []) {
    if (messages.length >= MAX_MESSAGES) break;
    if (!isRecord(m)) continue;
    const id = m.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
    const text = plainText(m.text, 500);
    if (!text) continue;
    seen.add(id);
    messages.push({ id, severity: m.severity === 'warning' ? 'warning' : 'info', text, link: safeLink(m.link) });
  }
  const language = readLang(body.language);
  return {
    unread,
    unreadText: plainText(body.unreadText, 40) || unreadWords(unread, lang),
    complete: body.complete !== false,
    panelUrl,
    messages,
    ...(language ? { language } : {}),
  };
}

/** Reads a response body as JSON, refusing one larger than MAX_ANSWER_BYTES. */
async function readJson(res: Response): Promise<unknown> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > MAX_ANSWER_BYTES) throw new Error('answer too large');
  if (!res.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_ANSWER_BYTES) throw new Error('answer too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

type CallResult = { status: number; body?: unknown } | null;

/** Asks the dashboard for the bar and forwards dismissals, with a short cache per session and language. */
export class SuiteBar {
  private readonly tokens: SessionTokens;
  /** The dashboard's address for calls from this server (SUITE_INTERNAL_URL, else SUITE_URL). */
  private readonly url: string;
  /** The dashboard's public address (SUITE_URL), which the bell links to. */
  private readonly suiteUrl: string;
  private readonly now: () => Date;
  private readonly cache = new Map<string, { at: number; bar: Bar | null }>();
  /** Calls in progress per session and language, so that parallel requests share one call. */
  private readonly pending = new Map<string, Promise<Bar | null>>();

  constructor(deps: { tokens: SessionTokens; url: string; suiteUrl: string; now: () => Date }) {
    this.tokens = deps.tokens;
    this.url = deps.url;
    this.suiteUrl = deps.suiteUrl;
    this.now = deps.now;
  }

  /**
   * The bar for the session `sessionToken`, or null when there is none: no access token (a session from before the
   * app kept tokens, or a failed refresh), or the dashboard refused, did not answer in 3 seconds or answered something
   * that is not a bar. An answer, also a failed one, is kept for a minute.
   */
  get(sessionToken: string, lang: Language, log?: TokenLog): Promise<Bar | null> {
    const key = `${lang}:${sessionKey(sessionToken)}`;
    const at = this.now().getTime();
    const kept = this.cache.get(key);
    if (kept && at - kept.at >= 0 && at - kept.at < BAR_CACHE_MS) return Promise.resolve(kept.bar);
    const running = this.pending.get(key);
    if (running) return running;
    const call: Promise<Bar | null> = this.fetchBar(sessionToken, lang, log)
      .then((bar) => {
        // Not kept when the session's answers were forgotten meanwhile (a dismissal, a new language or sign-out), nor
        // when it tells the page to change to the other language: a kept one could later turn a newer choice back.
        if (bar !== undefined && (bar?.language ?? lang) === lang && this.pending.get(key) === call) this.remember(key, bar);
        return bar ?? null;
      })
      .finally(() => {
        if (this.pending.get(key) === call) this.pending.delete(key);
      });
    this.pending.set(key, call);
    return call;
  }

  /** undefined: no token, nothing to keep (asking again costs nothing). */
  private async fetchBar(sessionToken: string, lang: Language, log?: TokenLog): Promise<Bar | null | undefined> {
    const accessToken = await this.tokens.accessToken(sessionToken, log);
    if (!accessToken) return undefined;
    const res = await this.call('GET', '/api/suite-bar', accessToken, lang, log);
    if (res?.status !== 200) return null;
    const bar = parseBar(res.body, this.suiteUrl, lang);
    if (!bar) log?.warn({ url: this.url }, 'JSP-IT Business Suite dashboard sent a suite bar of the wrong shape');
    return bar;
  }

  /** One call to the dashboard with the person's token. Never throws; null when it did not answer usably in time. */
  private async call(method: 'GET' | 'POST' | 'PUT', path: string, accessToken: string, lang: Language, log?: TokenLog, body?: object): Promise<CallResult> {
    try {
      const res = await fetch(`${this.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Accept-Language': lang,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        // The token is never sent anywhere else: a dashboard that redirects counts as not reachable.
        redirect: 'error',
        signal: AbortSignal.timeout(BAR_TIMEOUT_MS),
      });
      if (res.status !== 200) {
        void res.body?.cancel().catch(() => {});
        if (res.status !== 204) log?.warn({ url: this.url, status: res.status }, 'JSP-IT Business Suite dashboard refused a suite bar call');
        return { status: res.status };
      }
      return { status: 200, body: await readJson(res) };
    } catch (err) {
      log?.warn({ url: this.url, reason: err instanceof Error ? err.name : 'error' }, 'JSP-IT Business Suite dashboard not reachable');
      return null;
    }
  }

  private remember(key: string, bar: Bar | null): void {
    const at = this.now().getTime();
    if (this.cache.size >= MAX_CACHED) {
      for (const [k, v] of this.cache) if (at - v.at >= BAR_CACHE_MS || at < v.at) this.cache.delete(k);
      if (this.cache.size >= MAX_CACHED) this.cache.clear();
    }
    this.cache.set(key, { at, bar });
  }

  /** Forgets the kept answers of the session (after a dismissal, and at sign-out). */
  forget(sessionToken: string): void {
    const session = sessionKey(sessionToken);
    for (const lang of ['en', 'fi'] as const) {
      this.cache.delete(`${lang}:${session}`);
      this.pending.delete(`${lang}:${session}`);
    }
  }

  /**
   * Dismisses the message `id` for the person at the dashboard (and so in every app). Never fails: whatever the
   * dashboard answers, the banner goes away on this page.
   */
  async dismiss(sessionToken: string, id: number, lang: Language, log?: TokenLog): Promise<void> {
    this.forget(sessionToken);
    const accessToken = await this.tokens.accessToken(sessionToken, log);
    if (!accessToken) return;
    await this.call('POST', `/api/suite-bar/messages/${id}/dismiss`, accessToken, lang, log);
    // A call that started while the dismissal was under way must not bring the message back.
    this.forget(sessionToken);
  }

  /**
   * Tells the dashboard that the person chose `language` in this app, so that the whole suite follows. Never fails:
   * the app has changed its language already.
   */
  async chooseLanguage(sessionToken: string, language: Language, log?: TokenLog): Promise<void> {
    this.forget(sessionToken);
    const accessToken = await this.tokens.accessToken(sessionToken, log);
    if (!accessToken) return;
    await this.call('PUT', '/api/suite-bar/language', accessToken, language, log, { language });
    // An answer from before the choice must not turn the language back.
    this.forget(sessionToken);
  }
}
