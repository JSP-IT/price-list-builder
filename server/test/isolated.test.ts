// ISOLATED_MODE (integration contract of Business Suite, "Isolated mode"): the server makes no outbound
// connections. Server mode cannot work without the single sign-on provider, so only local mode can be isolated.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';

const ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const SERVER_MODE = { OIDC_ISSUER: 'https://auth.example.test/realms/suite', OIDC_CLIENT_SECRET: 'top-secret', PUBLIC_URL: 'https://app.example.test' };
/** Only what the server needs from this process, so that the settings are the test's own. */
const start = (env: Record<string, string>) => ({ env: { PATH: process.env.PATH ?? '', CLIENT_DIR: '', LOG_LEVEL: 'info', ...env } });

/** A server that stands for every other system and counts what reaches it. */
async function otherSystem() {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { requests, port: (server.address() as AddressInfo).port, close: () => new Promise((done) => server.close(done)) };
}

/** Loaded into the server before its own code: reports every connection that it opens, to any address at all. */
const REPORT_CONNECTIONS = [
  '--import',
  `data:text/javascript,${encodeURIComponent(`
    import { Socket } from 'node:net';
    const { connect } = Socket.prototype;
    Socket.prototype.connect = function (...args) {
      process.stderr.write('CONNECTION OPENED\\n');
      return connect.apply(this, args);
    };`)}`,
];

describe('ISOLATED_MODE', () => {
  it('is off by default and with false, and changes nothing then', () => {
    for (const env of [{}, { ISOLATED_MODE: '' }, { ISOLATED_MODE: 'false' }]) {
      expect(loadConfig(env)).toMatchObject({ isolated: false, ignoredSettings: [], oidc: null });
      expect(loadConfig({ ...SERVER_MODE, ...env }).oidc?.issuer).toBe(SERVER_MODE.OIDC_ISSUER);
    }
  });

  it('refuses any other value, so that a typing error never leaves the app connecting out', () => {
    for (const value of ['ture', 'yes', '1', 'TRUE', 'off']) {
      expect(() => loadConfig({ ISOLATED_MODE: value }), value).toThrow(/ISOLATED_MODE must be true or false/);
    }
  });

  it('stops the start together with OIDC_ISSUER, with an error that points to local mode', () => {
    const run = spawnSync(process.execPath, [ENTRY], { ...start({ ...SERVER_MODE, ISOLATED_MODE: 'true' }), encoding: 'utf8', timeout: 20_000 });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('ISOLATED_MODE=true does not work with OIDC_ISSUER');
    expect(run.stderr).toContain('Remove OIDC_ISSUER to use local mode');
    expect(run.stderr).not.toContain('top-secret');
  }, 30_000);

  it('stops it before anything is connected to, opened or created', async () => {
    const provider = await otherSystem();
    const dir = mkdtempSync(join(tmpdir(), 'isolated-'));
    try {
      const env = { ...SERVER_MODE, OIDC_ISSUER: `http://127.0.0.1:${provider.port}`, ISOLATED_MODE: 'true', DATABASE_PATH: join(dir, 'shared.db') };
      const app = spawn(process.execPath, [...REPORT_CONNECTIONS, ENTRY], start(env));
      let output = '';
      app.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      expect((await once(app, 'close'))[0]).toBe(1);
      expect(output).toContain('ISOLATED_MODE=true does not work with OIDC_ISSUER');
      expect(output).not.toContain('CONNECTION OPENED');
      expect(provider.requests).toEqual([]);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      await provider.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('would notice a connection to any address (the check of the tests here)', () => {
    const run = spawnSync(process.execPath, [...REPORT_CONNECTIONS, '-e', "fetch('http://127.0.0.1:65000/').catch(() => undefined)"], { encoding: 'utf8' });
    expect(run.stderr).toContain('CONNECTION OPENED');
  });

  it('serves local mode without OIDC_ISSUER, connects to nothing and logs what it ignores by name', async () => {
    const suite = await otherSystem();
    const other = `http://127.0.0.1:${suite.port}`;
    const free = await otherSystem();
    await free.close();
    // The shared data of an earlier server mode is still on the disk.
    const dir = mkdtempSync(join(tmpdir(), 'isolated-'));
    const database = join(dir, 'shared.db');
    openDatabase(database).close();
    const before = readFileSync(database);
    const app = spawn(
      process.execPath,
      [...REPORT_CONNECTIONS, ENTRY],
      start({
        ISOLATED_MODE: 'true',
        DATABASE_PATH: database,
        HOST: '127.0.0.1',
        PORT: String(free.port),
        OIDC_CLIENT_ID: 'app',
        OIDC_CLIENT_SECRET: 'top-secret',
        SUITE_URL: other,
        SUITE_INTERNAL_URL: other,
      }),
    );
    let output = '';
    app.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    app.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    try {
      const url = `http://127.0.0.1:${free.port}`;
      await expect.poll(() => fetch(`${url}/healthz`).then((r) => r.status, () => 0), { timeout: 15_000 }).toBe(200);
      expect(await (await fetch(`${url}/api/config`)).json()).toEqual({ mode: 'local' });
      for (const path of ['/api/suite/summary', '/api/suite/demo', '/api/suite-bar', '/api/data', '/auth/oidc/login']) {
        expect((await fetch(url + path, { headers: { authorization: 'Bearer x' }, redirect: 'manual' })).status, path).toBe(404);
      }
      // Without sign-in there is nothing to sign in to: no address reads or changes shared data.
      for (const [method, path] of [
        ['PUT', '/api/priceLists/a1'],
        ['DELETE', '/api/priceLists/a1'],
        ['POST', '/api/backup'],
        ['POST', '/api/suite/import'],
        ['POST', '/api/suite/demo'],
        ['POST', '/api/auth/logout'],
      ]) {
        const headers = { 'content-type': 'application/json', 'x-requested-with': 'price-list-builder', cookie: 'plb_session=x' };
        expect((await fetch(url + path, { method, headers, body: '{}' })).status, `${method} ${path}`).toBe(404);
      }
      expect(readFileSync(database).equals(before)).toBe(true);
      expect(existsSync(`${database}-wal`)).toBe(false);
      expect(output).not.toContain('CONNECTION OPENED');
      expect(suite.requests).toEqual([]);
      const line = output.split('\n').find((l) => l.includes('isolated mode: no outbound connections'));
      expect(JSON.parse(line!).ignored).toEqual(['OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'SUITE_URL', 'SUITE_INTERNAL_URL']);
      expect(output).not.toContain('top-secret');
      expect(output).not.toContain(other);
    } finally {
      app.kill();
      await suite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
