// Hash-based routing (#/lists/abc), so the built site works on any static web server and in any subfolder without
// server-side rewrite rules.

import { useSyncExternalStore } from 'react';

export type Route =
  | { page: 'lists' }
  | { page: 'editor'; id: string }
  | { page: 'templates'; id?: string }
  | { page: 'company' }
  | { page: 'settings' }
  | { page: 'notFound' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  if (path === '/' || path === '/lists') return { page: 'lists' };
  let m = /^\/lists\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (m) return { page: 'editor', id: m[1]! };
  if (path === '/templates') return { page: 'templates' };
  m = /^\/templates\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (m) return { page: 'templates', id: m[1]! };
  if (path === '/company') return { page: 'company' };
  if (path === '/settings') return { page: 'settings' };
  return { page: 'notFound' };
}

export function href(path: string): string {
  return `#${path}`;
}

export function navigate(path: string): void {
  window.location.hash = path;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
