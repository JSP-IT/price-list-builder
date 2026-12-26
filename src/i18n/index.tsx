import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Language } from '../domain/types';
import { translator, type MessageKey, type Translate } from './translate';

export { translator, type MessageKey, type Translate };

/** The language of the browser, for the first start: Finnish for Finnish browsers, otherwise English. */
export function browserLanguage(): Language {
  const languages = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  return languages.some((l) => l?.toLowerCase().startsWith('fi')) ? 'fi' : 'en';
}

interface I18n {
  language: Language;
  t: Translate;
}

const I18nContext = createContext<I18n>({ language: 'en', t: translator('en') });

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const value = useMemo(() => ({ language, t: translator(language) }), [language]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
