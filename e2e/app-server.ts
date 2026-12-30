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

/** A port that was free a moment ago: the server must come back at the same address after a break. */
export async function freePort() {
  const { port, close } = await otherSystem();
  await close();
  return port;
}

/** Starts the server with these settings only, and waits until it answers. */
export async function startApp(port: number, env: Record<string, string>) {
  const app = spawn(process.execPath, [resolve('server/src/index.ts')], {
    env: { PATH: process.env.PATH ?? '', HOST: '127.0.0.1', PORT: String(port), CLIENT_DIR: resolve('dist'), LOG_LEVEL: 'warn', ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; !(await fetch(`${origin}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 150 || app.exitCode !== null) throw new Error('The server did not start');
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
