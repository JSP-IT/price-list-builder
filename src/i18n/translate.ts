// The texts without React, so that the command-line tool (cli/) uses the same ones.
import type { Language } from '../domain/types';
import { en, type MessageKey } from './en';
import { fi } from './fi';

export type { MessageKey };

const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, fi };

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export function translator(language: Language): Translate {
  const messages = MESSAGES[language];
  return (key, params) => {
    const text = messages[key] ?? en[key] ?? key;
    return params ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m)) : text;
  };
}
