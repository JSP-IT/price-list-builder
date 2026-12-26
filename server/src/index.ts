// Starts the server. Without OIDC_ISSUER (local mode) it only serves the web client, which keeps its data in the
// browser; with OIDC_ISSUER (server mode) it also opens the database and serves the API.
import { buildApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';
import { openDatabase, type Db } from './db/database.ts';

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  // Refuse to start with a clear message rather than run a half-configured server mode.
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

let db: Db | null = null;
if (config.oidc) {
  try {
    db = openDatabase(config.databasePath);
  } catch (err) {
    console.error(`Cannot open the database ${config.databasePath}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

const app = await buildApp({ config, db, logger: { level: config.logLevel } });
if (config.oidc) {
  app.log.info({ issuer: config.oidc.issuer, clientId: config.oidc.clientId, database: config.databasePath }, 'server mode: single sign-on and shared data');
} else {
  app.log.info('local mode: the data stays in each browser');
  if (config.isolated) app.log.info({ ignored: config.ignoredSettings }, 'isolated mode: no outbound connections');
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  db?.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.host, port: config.port });
