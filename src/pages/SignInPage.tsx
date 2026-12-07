import { useEffect } from 'react';
import { FileText, LoaderCircle, LogIn } from 'lucide-react';
import { useI18n } from '../i18n';
import { browser, signInUrl, type AuthStatus } from '../session';

/**
 * Server mode without a session. People sign in only through single sign-on, so the page goes there by itself and
 * comes back to the page the person wanted. It waits for a click instead right after signing out (with a notice),
 * when the session has ended while the app was open, and when it went to single sign-on less than a minute ago (the
 * server's loop guard).
 */
export function SignInPage({ status, sessionEnded = false }: { status: AuthStatus; sessionEnded?: boolean }) {
  const { t } = useI18n();
  const auto = status.ssoAuto && !status.signedOut && !sessionEnded;
  const url = signInUrl();

  useEffect(() => {
    if (auto) browser.assign(url);
  }, [auto, url]);

  if (auto)
    return (
      <div className="startup" aria-busy="true">
        <LoaderCircle size={28} className="spin" aria-hidden />
        <p>{t('auth.redirecting')}</p>
      </div>
    );

  const provider = status.sso.providerName;
  return (
    <main className="sign-in" id="main">
      <div className="card sign-in-card">
        <p className="brand">
          <span className="brand-mark" aria-hidden>
            <FileText size={18} />
          </span>
          <span>{t('app.name')}</span>
        </p>
        <h1>{t('auth.title')}</h1>
        {status.signedOut && !sessionEnded && <p className="notice notice-success">{t('auth.signedOut')}</p>}
        {sessionEnded && <p className="notice notice-warning">{t('auth.sessionExpired')}</p>}
        <p className="muted">{t('auth.text')}</p>
        <a className="button button-primary" href={url}>
          <LogIn size={16} aria-hidden /> {provider ? t('auth.ssoNamed', { name: provider }) : t('auth.sso')}
        </a>
      </div>
    </main>
  );
}
