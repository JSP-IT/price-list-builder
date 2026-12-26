// The Content-Security-Policy is the same however the app is served: by nginx.conf, by this server, by the page itself
// on a static host that sends no headers, and in the examples of the README.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../src/app.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const FRAME_ANCESTORS = "; frame-ancestors 'none'";

describe('the Content-Security-Policy', () => {
  it('lets the page connect only to its own origin, and load only from it', () => {
    const directives = new Map(CONTENT_SECURITY_POLICY.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
    expect(directives.get('connect-src')).toEqual(["'self'"]);
    for (const name of ['default-src', 'script-src', 'style-src', 'font-src']) expect(directives.get(name), name).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|wss?:|\*|unsafe/);
    expect(CONTENT_SECURITY_POLICY.endsWith(FRAME_ANCESTORS)).toBe(true);
  });

  it('is the same in every place of nginx.conf and the README', () => {
    const nginx = [...read('nginx.conf').matchAll(/Content-Security-Policy "([^"]*)"/g)].map((m) => m[1]);
    expect(nginx).toEqual([CONTENT_SECURITY_POLICY, CONTENT_SECURITY_POLICY]);
    const readme = [...read('README.md').matchAll(/Content-Security-Policy "([^"]*)"/g)].map((m) => m[1]);
    expect(new Set(readme)).toEqual(new Set([CONTENT_SECURITY_POLICY]));
  });

  it('is in index.html too, before anything is loaded, without frame-ancestors, which a meta element cannot carry', () => {
    const html = read('index.html');
    const meta = [...html.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/g)];
    expect(meta.map((m) => m[1])).toEqual([CONTENT_SECURITY_POLICY.replace(FRAME_ANCESTORS, '')]);
    expect(meta[0]!.index).toBeLessThan(html.search(/<(link|script)/));
  });
});
