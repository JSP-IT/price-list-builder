// The suite bar of JSP-IT Business Suite (server mode with SUITE_URL and single sign-on): a bell with the person's
// unread notifications in the header, and the administrators' messages as banners under the
// header. The page asks this app's own server (/api/suite-bar), which asks the dashboard with the person's token; the
// browser never gets the token. On any error nothing is shown, and the link back to the dashboard stays as it is.
// Texts are rendered as plain text.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ExternalLink, X } from 'lucide-react';
import { LANGUAGES, type Language } from '../domain/types';
import { useI18n } from '../i18n';
import { api } from '../storage/remote';

/** The page waits at most this long for the bar. */
export const SUITE_BAR_TIMEOUT_MS = 3_000;
/** The count is asked again this often while the page is open and visible. */
export const SUITE_BAR_REFRESH_MS = 5 * 60_000;

export interface SuiteBarMessage {
  id: number;
  severity: 'info' | 'warning';
  text: string;
  link: string | null;
}

export interface SuiteBarState {
  unread: number;
  unreadText: string;
  complete: boolean;
  panelUrl: string;
  messages: SuiteBarMessage[];
  /** The language the person has chosen in the suite, or null when it is not known. */
  language: Language | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** The bar from the server's answer, checked once more; null when it is not usable. */
export function checkSuiteBar(body: unknown): SuiteBarState | null {
  if (!isRecord(body)) return null;
  const { unread, unreadText, panelUrl } = body;
  if (typeof unread !== 'number' || !Number.isSafeInteger(unread) || unread < 0) return null;
  if (typeof unreadText !== 'string' || typeof panelUrl !== 'string' || !isHttpUrl(panelUrl)) return null;
  const messages: SuiteBarMessage[] = [];
  for (const m of Array.isArray(body.messages) ? body.messages.slice(0, 10) : []) {
    if (!isRecord(m) || typeof m.id !== 'number' || !Number.isSafeInteger(m.id) || m.id <= 0) continue;
    if (typeof m.text !== 'string' || !m.text.trim()) continue;
    const link = typeof m.link === 'string' && isHttpUrl(m.link) ? m.link : null;
    messages.push({ id: m.id, severity: m.severity === 'warning' ? 'warning' : 'info', text: m.text, link });
  }
  return { unread, unreadText: unreadText.slice(0, 40), complete: body.complete !== false, panelUrl, messages, language: LANGUAGES.find((l) => l === body.language) ?? null };
}

/** The number on the badge: 99+ above 99. */
export const badgeText = (unread: number): string => (unread > 99 ? '99+' : String(unread));

/** Asks this app's server for the bar in the person's language, waiting at most 3 seconds. Null on anything but a usable 200. */
export async function loadSuiteBar(language: Language): Promise<SuiteBarState | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUITE_BAR_TIMEOUT_MS);
  try {
    const res = await fetch('/api/suite-bar', {
      headers: { Accept: 'application/json', 'Accept-Language': language },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    return checkSuiteBar(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The bar while `enabled`: asked after the page has appeared, again every five minutes while the tab is visible, and
 * again when the language changes. `announcement` is the count in words when it grew while the page was open, for a
 * polite live region.
 *
 * The suite has one language for a person. When the answer has another one than the page, `onLanguage` takes it into
 * use. A change of `language` that did not come that way is the person's own choice: it is told to the suite first, and
 * then the bar is asked again for its texts.
 */
export function useSuiteBar(enabled: boolean, language: Language, onLanguage?: (language: Language) => void) {
  const [bar, setBar] = useState<SuiteBarState | null>(null);
  const [dismissed, setDismissed] = useState<number[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const lastUnread = useRef<number | null>(null);
  /** The language of the page when the bar was asked last. */
  const pageLanguage = useRef<Language | null>(null);
  /** The language the suite told last. Followed only when it changes, so that a choice the suite did not get stays. */
  const suiteLanguage = useRef<Language | null>(null);
  /** The language that `onLanguage` was given and the page has not changed to yet. */
  const followed = useRef<Language | null>(null);
  /** Choices are told one after another, so that the last one stays. */
  const telling = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!enabled) return undefined;
    const changed = pageLanguage.current !== null && pageLanguage.current !== language;
    const chosen = changed && language !== followed.current;
    pageLanguage.current = language;
    followed.current = null;
    let active = true;
    let asking = !chosen;
    const load = async (follow: boolean) => {
      const next = await loadSuiteBar(language);
      if (!active) return;
      if (next) {
        if (lastUnread.current !== null && next.unread > lastUnread.current) setAnnouncement(next.unreadText);
        lastUnread.current = next.unread;
      }
      setBar(next);
      const told = next?.language;
      if (!told || told === suiteLanguage.current) return;
      suiteLanguage.current = told;
      if (!follow || told === language || !onLanguage) return;
      followed.current = told;
      onLanguage(told);
    };
    const tell = async () => {
      telling.current = telling.current.then(() => api('PUT', '/api/suite-bar/language', { language })).catch(() => undefined);
      await telling.current;
      if (!active) return;
      asking = true;
      await load(false);
    };
    // The answer that follows a change never changes the language again: it could be from before the change, and the page
    // and the suite could take turns.
    void (chosen ? tell() : load(!changed));
    const timer = window.setInterval(() => {
      if (asking && document.visibilityState !== 'hidden') void load(true);
    }, SUITE_BAR_REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [enabled, language, onLanguage]);

  /** Removes the banner on this page at once and tells the dashboard; a failure changes nothing here. */
  const dismiss = useCallback((id: number) => {
    setDismissed((d) => [...d, id]);
    void api('POST', `/api/suite-bar/messages/${id}/dismiss`).catch(() => undefined);
  }, []);

  const shown = enabled ? bar : null;
  return {
    bar: shown,
    messages: shown ? shown.messages.filter((m) => !dismissed.includes(m.id)) : [],
    announcement: enabled ? announcement : '',
    dismiss,
  };
}

export type SuiteBarView = ReturnType<typeof useSuiteBar>;

/** The bell: a link to the dashboard's notification panel, with the unread count as a badge. */
export function SuiteBell({ bar }: { bar: SuiteBarState }) {
  const { t } = useI18n();
  const label = t('suiteBar.notifications');
  // A screen reader hears "Notifications, 3 unread": the badge's words come from the dashboard's unreadText.
  return (
    <a className="suite-bell" href={bar.panelUrl} title={label} aria-label={bar.unread > 0 && bar.unreadText ? `${label}, ${bar.unreadText}` : label}>
      <Bell size={18} aria-hidden />
      {bar.unread > 0 && (
        <span className="suite-bell-badge" aria-hidden>
          {badgeText(bar.unread)}
        </span>
      )}
    </a>
  );
}

/** A visually hidden polite live region that tells when the count grew. */
export function SuiteBarAnnouncer({ text }: { text: string }) {
  return (
    <div className="visually-hidden" aria-live="polite" data-testid="suite-bar-live">
      {text}
    </div>
  );
}

/** The administrators' messages, each as a banner with the severity in words, "Read more" and "Dismiss". */
export function SuiteBanners({ messages, onDismiss }: { messages: SuiteBarMessage[]; onDismiss: (id: number) => void }) {
  const { t } = useI18n();
  if (messages.length === 0) return null;
  const dismiss = (id: number) => {
    onDismiss(id);
    // The banner goes away; focus moves to the page's main content.
    document.getElementById('main')?.focus();
  };
  return (
    <div className="suite-banners">
      {messages.map((m) => (
        <div key={m.id} className={`notice suite-banner ${m.severity === 'warning' ? 'notice-warning' : 'suite-banner-info'}`}>
          <p className="suite-banner-text">
            <strong>{t(m.severity === 'warning' ? 'suiteBar.warning' : 'suiteBar.info')}:</strong> {m.text}
            {m.link && (
              <>
                {' '}
                <a href={m.link} target="_blank" rel="noopener noreferrer">
                  {t('suiteBar.readMore')} <ExternalLink size={12} aria-hidden />
                  <span className="visually-hidden"> {t('suiteBar.newTab')}</span>
                </a>
              </>
            )}
          </p>
          <button type="button" className="button button-small suite-banner-dismiss" onClick={() => dismiss(m.id)}>
            <X size={14} aria-hidden /> {t('suiteBar.dismiss')}
          </button>
        </div>
      ))}
    </div>
  );
}
