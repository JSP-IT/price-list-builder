// Who is using the application and what they may do. In local mode there is no sign-in and the person may do
// everything. In server mode people sign in through single sign-on, and their role decides: viewers read, editors
// also change templates and price lists, and administrators also the shared settings and company details.

import { createContext, useContext } from 'react';
import { api } from './storage/remote';

export type Role = 'viewer' | 'editor' | 'admin';

export interface User {
  name: string;
  email: string;
  role: Role;
}

/** The server's answer to GET /api/auth/status. */
export interface AuthStatus {
  user: User | null;
  sso: { providerName: string | null };
  suiteUrl: string | null;
  /** Go to single sign-on without asking: not right after sign-out, and at most once a minute (loop guard). */
  ssoAuto: boolean;
  signedOut: boolean;
  /** The language chosen in the suite, once after a sign-in that named it. */
  language?: string;
  /** The suite bar (notification bell and administrators' messages) is on: SUITE_URL with single sign-on. */
  suiteBar?: boolean;
}

/** The answer to GET /api/config in server mode. */
export interface ServerConfig {
  mode: 'server';
  providerName?: string;
  suiteUrl?: string;
}

export interface Access {
  mode: 'local' | 'server';
  user: User | null;
  /** Create, change and delete templates and price lists. */
  canEdit: boolean;
  /** Change the shared settings and company details, import backups. */
  canAdmin: boolean;
  suiteUrl: string | null;
  /** Show the suite bar: ask this app's server for the bell's count and the administrators' messages. */
  suiteBar: boolean;
}

export const LOCAL_ACCESS: Access = { mode: 'local', user: null, canEdit: true, canAdmin: true, suiteUrl: null, suiteBar: false };

export function serverAccess(status: AuthStatus): Access {
  const role = status.user?.role;
  return {
    mode: 'server',
    user: status.user,
    canEdit: role === 'editor' || role === 'admin',
    canAdmin: role === 'admin',
    suiteUrl: status.suiteUrl,
    suiteBar: status.suiteBar === true && Boolean(status.suiteUrl),
  };
}

const AccessContext = createContext<Access>(LOCAL_ACCESS);
export const AccessProvider = AccessContext.Provider;

export function useAccess(): Access {
  return useContext(AccessContext);
}

/**
 * Asks the app's own server whether it runs in server mode. A static web server answers 404 or an HTML page, and the
 * page may have no server at all: all of these mean local mode (null).
 */
export async function detectServerMode(): Promise<ServerConfig | null> {
  try {
    const res = await fetch('/api/config', { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    return body && typeof body === 'object' && (body as { mode?: unknown }).mode === 'server' ? (body as ServerConfig) : null;
  } catch {
    return null;
  }
}

export function authStatus(): Promise<AuthStatus> {
  return api<AuthStatus>('GET', '/api/auth/status');
}

/** The address that signs in and comes back to the page the person is on. */
export function signInUrl(): string {
  const { pathname, search, hash } = window.location;
  return `/auth/oidc/login?next=${encodeURIComponent(`${pathname}${search}${hash}` || '/')}`;
}

/** Ends the session. Returns the provider's sign-out address, where the browser goes next, if there is one. */
export async function signOut(): Promise<string | null> {
  const res = await api<{ ok: boolean; logoutUrl?: string }>('POST', '/api/auth/logout').catch(() => null);
  return res?.logoutUrl ?? null;
}

/** Full-page navigation, e.g. to the single sign-on provider. An object of its own so that tests can replace it. */
export const browser = {
  assign(url: string): void {
    window.location.assign(url);
  },
};
