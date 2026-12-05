import { useEffect, useState, type ReactNode } from 'react';
import { Building2, CircleAlert, Cloud, CloudOff, FileText, LoaderCircle, Palette, Settings as SettingsIcon } from 'lucide-react';
import { ToastProvider } from './components/Toasts';
import { LANGUAGES, type Language } from './domain/types';
import { I18nProvider, browserLanguage, translator, useI18n } from './i18n';
import { CompanyPage } from './pages/CompanyPage';
import { EditorPage } from './pages/EditorPage';
import { ListsPage } from './pages/ListsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { href, useRoute, type Route } from './router';
import { StoreProvider, useStore, useStoreState } from './storage/context';
import { AppStore } from './storage/store';

function SaveStatus() {
  const { t } = useI18n();
  const { status } = useStoreState();
  if (status === 'error')
    return (
      <span className="save-status error" role="alert">
        <CloudOff size={16} aria-hidden /> {t('status.error')}
      </span>
    );
  return (
    <span className="save-status" aria-live="polite">
      {status === 'saving' ? <LoaderCircle size={16} className="spin" aria-hidden /> : <Cloud size={16} aria-hidden />}
      <span className="label">{status === 'saving' ? t('status.saving') : t('status.saved')}</span>
    </span>
  );
}

function Header({ route }: { route: Route }) {
  const { t, language } = useI18n();
  const store = useStore();
  const section = route.page === 'editor' ? 'lists' : route.page;
  const links = [
    { page: 'lists', path: '/', label: t('nav.lists'), icon: FileText },
    { page: 'templates', path: '/templates', label: t('nav.templates'), icon: Palette },
    { page: 'company', path: '/company', label: t('nav.company'), icon: Building2 },
    { page: 'settings', path: '/settings', label: t('nav.settings'), icon: SettingsIcon },
  ] as const;
  return (
    <header className="app-header">
      <a className="brand" href={href('/')}>
        <span className="brand-mark" aria-hidden>
          <FileText size={18} />
        </span>
        <span>{t('app.name')}</span>
      </a>
      <nav className="main-nav" aria-label={t('nav.main')}>
        {links.map(({ page, path, label, icon: Icon }) => (
          <a key={page} href={href(path)} aria-current={section === page ? 'page' : undefined}>
            <Icon size={16} aria-hidden /> <span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="header-tools">
        <SaveStatus />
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
  const language = store.data.settings.language;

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
      <Header route={route} />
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

/** Opens the browser database, then shows the application. */
export function App({ open = openDefault }: { open?: (language: Language) => Promise<AppStore> }) {
  const [store, setStore] = useState<AppStore | null>(null);
  const [failed, setFailed] = useState(false);
  const [language] = useState(browserLanguage);

  useEffect(() => {
    let cancelled = false;
    open(language).then(
      (s) => {
        if (!cancelled) setStore(s);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [open, language]);

  const t = translator(language);
  if (failed)
    return (
      <div className="startup">
        <CircleAlert size={32} aria-hidden />
        <h1>{t('startup.failedTitle')}</h1>
        <p>{t('startup.failedText')}</p>
      </div>
    );
  if (!store)
    return (
      <div className="startup" aria-busy="true">
        <LoaderCircle size={28} className="spin" aria-hidden />
        <p>{t('startup.loading')}</p>
      </div>
    );
  return (
    <StoreProvider store={store}>
      <Localized>
        <ToastProvider>
          <Shell />
        </ToastProvider>
      </Localized>
    </StoreProvider>
  );
}
