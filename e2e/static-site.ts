// The same file as in the other browser apps of Business Suite (Business Calendar has it in JavaScript).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, sep } from 'node:path';
import type { BrowserContext } from '@playwright/test';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Serves a folder like a plain static web host: no security headers (so the page's own Content-Security-Policy is the
 * one that counts) and nothing behind /api/ but the build's file. Keeps every request, with its method and path. A
 * port of its own, or the given one: a site that comes back at the same address.
 */
export async function serveStatic(root: string, port = 0) {
  const requests: string[] = [];
  // Read once, by address: a request chooses only from these, never a path on the disk.
  const files = new Map(
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((name) => statSync(join(root, name)).isFile())
      .map((name): [string, Buffer] => [`/${name.split(sep).join('/')}`, readFileSync(join(root, name))]),
  );
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    requests.push(`${req.method} ${path}`);
    const file = path === '/' ? '/index.html' : path;
    const content = files.get(file);
    if (content) res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(content);
    else res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  };
}

/**
 * Blocks every request to another origin and lists what local mode must not do: another origin, a method other than
 * GET, a WebSocket, or an /api/ address other than the mode check. data: and blob: addresses never leave the browser.
 */
export async function watchRequests(context: BrowserContext, origin: string): Promise<string[]> {
  const forbidden: string[] = [];
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== origin, (route) => route.abort());
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    const allowed = url.origin === origin && request.method() === 'GET' && (!url.pathname.startsWith('/api/') || url.pathname === '/api/config');
    if (!allowed) forbidden.push(`${request.method()} ${request.url()}`);
  });
  context.on('page', (page) => page.on('websocket', (socket) => forbidden.push(`WebSocket ${socket.url()}`)));
  return forbidden;
}
