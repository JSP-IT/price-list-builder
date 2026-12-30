import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, Building2, CircleAlert, Cloud, CloudOff, Eye, FileText, LoaderCircle, LogOut, Menu, Palette, Settings as SettingsIcon } from 'lucide-react';
import { SuiteBanners, SuiteBarAnnouncer, SuiteBell, useSuiteBar, type SuiteBarState } from './components/SuiteBar';
import { ToastProvider, useToast } from './components/Toasts';
import { LANGUAGES, type Language } from './domain/types';
import { I18nProvider, browserLanguage, translator, useI18n } from './i18n';
import { CompanyPage } from './pages/CompanyPage';
import { EditorPage } from './pages/EditorPage';
import { ListsPage } from './pages/ListsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignInPage } from './pages/SignInPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { href, useRoute, type Route } from './router';
import {
  AccessProvider,
  LOCAL_ACCESS,
  authStatus,
  browser,
  detectServerMode,
  serverAccess,
  signInUrl,
  signOut,
  useAccess,
  type Access,
  type AuthStatus,
  type ServerConfig,
} from './session';
import { StoreProvider, useStore, useStoreState } from './storage/context';
import { RemoteDatabase, RemoteError, saveLanguage, savedLanguage } from './storage/remote';
import { AppStore } from './storage/store';

function SaveStatus() {
  const { t } = useI18n();
  const { mode } = useAccess();
  const { status } = useStoreState();
  if (status === 'error')
    return (
      <span className="save-status error" role={mode === 'local' ? 'alert' : undefined}>
        {/* In server mode the problem is explained below the header. */}
        <CloudOff size={16} aria-hidden /> {mode === 'local' ? t('status.error') : <span className="label">{t('status.notSaved')}</span>}
      </span>
    );
  return (
    <span className="save-status" aria-live="polite">
      {status === 'saving' ? <LoaderCircle size={16} className="spin" aria-hidden /> : <Cloud size={16} aria-hidden />}
      <span className="label">{status === 'saving' ? t('status.saving') : mode === 'server' ? t('status.savedShared') : t('status.saved')}</span>
    </span>
  );
}

/** The way back to the suite: first in the header at every width, always with the same text; on a row of its own where there is little room. */
function SuiteLink() {
  const { t } = useI18n();
  const { suiteUrl } = useAccess();
  if (!suiteUrl) return null;
  return (
    <a className="suite-link" href={suiteUrl.endsWith('/') ? suiteUrl : `${suiteUrl}/`}>
      <ArrowLeft size={16} aria-hidden />
      <span>{t('nav.suite')}</span>
    </a>
  );
}

/** Server mode: the suite bar's bell, the signed-in person and signing out. */
function UserTools({ bar }: { bar: SuiteBarState | null }) {
  const { t } = useI18n();
  const { user } = useAccess();
  const store = useStore();
  if (!user) return null;
  const out = async () => {
    await store.flush();
    const logoutUrl = await signOut();
    // A single sign-on session also ends at the provider, which then returns to the app's start page.
    browser.assign(logoutUrl ?? '/');
  };
  return (
    <div className="user-tools">
      {bar && <SuiteBell bar={bar} />}
      <span className="user-name" title={user.email}>
        {t('auth.user', { name: user.name, role: t(`auth.role.${user.role}`) })}
      </span>
      <button type="button" className="icon-button" onClick={() => void out()} aria-label={t('auth.signOut')} title={t('auth.signOut')}>
        <LogOut size={18} aria-hidden />
      </button>
    </div>
  );
}

/** Server mode: why the last change was not saved, with what the person can do about it. */
function SyncProblem() {
  const { t } = useI18n();
  const store = useStore();
  const { status, problem } = useStoreState();
  const { mode } = useAccess();
  if (mode !== 'server' || status !== 'error' || !problem) return null;
  return (
    <div className="sync-problem notice notice-error" role="alert">
      <CircleAlert size={18} aria-hidden />
      <span>{t(`sync.${problem}`)}</span>
      {problem === 'session' && (
        <a className="button button-small" href={signInUrl()}>
          {t('sync.signIn')}
        </a>
      )}
      {(problem === 'forbidden' || problem === 'invalid') && (
        <button type="button" className="button button-small" onClick={() => void store.reload().catch(() => undefined)}>
          {t('sync.reload')}
        </button>
      )}
    </div>
  );
}

function Header({ route, bar }: { route: Route; bar: SuiteBarState | null }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { mode } = useAccess();
  // The menu button shows only on narrow screens; on others the links are always there.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !menuOpen) return;
    setMenuOpen(false);
    menuButton.current?.focus();
  };
  const section = route.page === 'editor' ? 'lists' : route.page;
  const links = [
    { page: 'lists', path: '/', label: t('nav.lists'), icon: FileText },
    { page: 'templates', path: '/templates', label: t('nav.templates'), icon: Palette },
    { page: 'company', path: '/company', label: t('nav.company'), icon: Building2 },
    { page: 'settings', path: '/settings', label: t('nav.settings'), icon: SettingsIcon },
  ] as const;
  return (
    <header className={mode === 'server' ? 'app-header app-header-server' : 'app-header'} onKeyDown={onKeyDown}>
      <SuiteLink />
      <button ref={menuButton} type="button" className="icon-button menu-button" aria-expanded={menuOpen} aria-controls="main-nav" aria-label={t('nav.menu')} title={t('nav.menu')} onClick={() => setMenuOpen(!menuOpen)}>
        <Menu size={20} aria-hidden />
      </button>
      <a className="brand" href={href('/')}>
        <span className="brand-mark" aria-hidden>
          <FileText size={18} />
        </span>
        <span>{t('app.name')}</span>
      </a>
      <nav id="main-nav" className={menuOpen ? 'main-nav open' : 'main-nav'} aria-label={t('nav.main')} onClick={() => setMenuOpen(false)}>
        {links.map(({ page, path, label, icon: Icon }) => (
          <a key={page} href={href(path)} aria-current={section === page ? 'page' : undefined}>
            <Icon size={16} aria-hidden /> <span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="header-tools">
        <SaveStatus />
        <UserTools bar={bar} />
        <label className="visually-hidden" htmlFor="app-language">
          {t('settings.language')}
        </label>
        <select id="app-language" className="language-select" value={language} onChange={(e) => store.updateSettings((s) => ({ ...s, language: e.target.value as Language }))}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}

function Shell() {
  const route = useRoute();
  const { t } = useI18n();
  const store = useStore();
  const notify = useToast();
  const access = useAccess();
  const { conflicts } = useStoreState();
  const language = store.data.settings.language;
  const seenConflicts = useRef(conflicts);
  // The language chosen in the suite is taken into use like with the app's own switch.
  const followLanguage = useCallback((chosen: Language) => store.updateSettings((s) => ({ ...s, language: chosen })), [store]);
  const suite = useSuiteBar(access.suiteBar, language, followLanguage);

  // Server mode: a change that someone else made meanwhile was shown instead of this browser's.
  useEffect(() => {
    if (conflicts > seenConflicts.current) notify(t('sync.conflict'), 'error');
    seenConflicts.current = conflicts;
  }, [conflicts, notify, t]);

  // Server mode: other people's changes are loaded when the window is shown again.
  useEffect(() => {
    if (!store.shared) return;
    const onVisibility = () => document.visibilityState === 'visible' && void store.refresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [store]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t('app.name');
  }, [language, t]);

  // Pending changes are written when the tab is hidden or closed.
  useEffect(() => {
    const flush = () => void store.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [store]);

  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [route.page]);

  return (
    <>
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <Header route={route} bar={suite.bar} />
      <SuiteBanners messages={suite.messages} onDismiss={suite.dismiss} />
      <SuiteBarAnnouncer text={suite.announcement} />
      <SyncProblem />
      {access.mode === 'server' && !access.canEdit && (
        <p className="access-note">
          <Eye size={16} aria-hidden /> {t('access.viewer')}
        </p>
      )}
      <main id="main" tabIndex={-1}>
        {route.page === 'lists' && <ListsPage />}
        {route.page === 'editor' && <EditorPage key={route.id} id={route.id} />}
        {route.page === 'templates' && <TemplatesPage id={route.id} />}
        {route.page === 'company' && <CompanyPage />}
        {route.page === 'settings' && <SettingsPage />}
        {route.page === 'notFound' && (
          <div className="page">
            <h1>{t('app.notFound')}</h1>
            <a className="button" href={href('/')}>
              {t('nav.lists')}
            </a>
          </div>
        )}
      </main>
    </>
  );
}

function Localized({ children }: { children: ReactNode }) {
  const { data } = useStoreState();
  return <I18nProvider language={data.settings.language}>{children}</I18nProvider>;
}

const openDefault = (language: Language) => AppStore.open(language);
const connectDefault = (language: Language) => AppStore.open(language, new RemoteDatabase(language));

type Phase =
  | { kind: 'loading' }
  | { kind: 'failed'; server: boolean }
  | { kind: 'signIn'; status: AuthStatus }
  | { kind: 'ready'; store: AppStore; access: Access };

interface AppProps {
  /** Opens the browser database (local mode). */
  open?: (language: Language) => Promise<AppStore>;
  /** Loads the shared data from the server (server mode). */
  connect?: (language: Language) => Promise<AppStore>;
  /** Asks the server for its mode; null means local mode. */
  detect?: () => Promise<ServerConfig | null>;
}

/**
 * Finds out the mode, then opens the browser database (local mode) or signs in and loads the shared data from the
 * server (server mode), and shows the application.
 */
export function App({ open = openDefault, connect = connectDefault, detect = detectServerMode }: AppProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [language] = useState(browserLanguage);
  /** The language of the screens before the app itself. */
  const [startLanguage, setStartLanguage] = useState(language);

  useEffect(() => {
    let cancelled = false;
    const show = (p: Phase) => !cancelled && setPhase(p);
    void (async () => {
      let server: ServerConfig | null;
      try {
        server = await detect();
      } catch {
        return show({ kind: 'failed', server: true });
      }
      if (!server) {
        open(language).then(
          (store) => show({ kind: 'ready', store, access: LOCAL_ACCESS }),
          () => show({ kind: 'failed', server: false }),
        );
        return;
      }
      try {
        const status = await authStatus();
        // A person who comes from the suite brings its language: saved like a choice with the app's own switch, before
        // the first page.
        const chosen = LANGUAGES.find((l) => l === status.language);
        if (chosen) saveLanguage(chosen);
        const first = chosen ?? savedLanguage() ?? language;
        if (!cancelled) setStartLanguage(first);
        if (!status.user) return show({ kind: 'signIn', status });
        show({ kind: 'ready', store: await connect(first), access: serverAccess(status) });
      } catch (e) {
        // The session may have ended between the two requests.
        if (e instanceof RemoteError && e.status === 401) {
          const status = await authStatus().catch(() => null);
          if (status && !status.user) return show({ kind: 'signIn', status });
        }
        show({ kind: 'failed', server: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, connect, detect, language, attempt]);

  const t = translator(startLanguage);
  if (phase.kind === 'failed')
    return (
      <div className="startup">
        <CircleAlert size={32} aria-hidden />
        <h1>{phase.server ? t('startup.serverFailedTitle') : t('startup.failedTitle')}</h1>
        <p>{phase.server ? t('startup.serverFailedText') : t('startup.failedText')}</p>
        {phase.server && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setPhase({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            {t('startup.retry')}
          </button>
        )}
      </div>
    );
  if (phase.kind === 'signIn')
    return (
      <I18nProvider language={startLanguage}>
        <SignInPage status={phase.status} />
      </I18nProvider>
    );
  if (phase.kind === 'loading')
    return (
      <div className="startup" aria-busy="true">
        <LoaderCircle size={28} className="spin" aria-hidden />
        <p>{t('startup.loading')}</p>
      </div>
    );
  return (
    <AccessProvider value={phase.access}>
      <StoreProvider store={phase.store}>
        <Localized>
          <ToastProvider>
            <Shell />
          </ToastProvider>
        </Localized>
      </StoreProvider>
    </AccessProvider>
  );
}
