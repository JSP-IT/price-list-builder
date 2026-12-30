// The application's own server (server/), started like in production, for the browser tests that need it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

/** An HTTP server that stands for every other system and counts what reaches it. */
export async function otherSystem() {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { requests, port: (server.address() as AddressInfo).port, close: () => new Promise((done) => server.close(done)) };
}

/**
 * A free port for a server that must come back at the same address after a break. Not one that the system gives out for
 * outgoing connections (from 32768 up on Linux): during the break another program could get it.
 */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 10_000);
    const server = createServer();
    const free = await new Promise<boolean>((done) => server.once('error', () => done(false)).listen(port, '127.0.0.1', () => done(true)));
    if (!free) continue;
    await new Promise((done) => server.close(done));
    return port;
  }
}

/** Starts the server with these settings only, and waits until it answers. */
export async function startApp(port: number, env: Record<string, string>) {
  const app = spawn(process.execPath, [resolve('server/src/index.ts')], {
    env: { PATH: process.env.PATH ?? '', HOST: '127.0.0.1', PORT: String(port), CLIENT_DIR: resolve('dist'), LOG_LEVEL: 'warn', ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; !(await fetch(`${origin}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 300 || app.exitCode !== null) throw new Error(app.exitCode === null ? 'The server does not answer' : `The server stopped with code ${app.exitCode}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  return {
    origin,
    stop: async () => {
      const ended = once(app, 'exit');
      app.kill('SIGKILL');
      await ended;
    },
  };
}
