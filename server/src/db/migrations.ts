// Schema migrations, in order. Never change a released migration: add a new one.
// Timestamps are ISO 8601 UTC strings ("YYYY-MM-DDTHH:MM:SS.sssZ"), so they sort as text.

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: '001_initial',
    sql: `
-- People come only through single sign-on: there are no passwords. The provider's subject (unique, nullable as in the
-- suite's integration contract) links a person to a user; name, email and role are updated at every sign-in.
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  oidc_subject TEXT    UNIQUE,
  email        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name         TEXT    NOT NULL,
  role         TEXT    NOT NULL CHECK (role IN ('viewer', 'editor', 'admin')),
  disabled     INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);

-- Only the SHA-256 hash of a session token is stored, with the provider's ID token for signing out there.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT    NOT NULL,
  expires_at   TEXT    NOT NULL,
  id_token     TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The organisation's data, as the JSON documents of the backup format: the shared settings and the company details
-- (one record each, id "default"), own templates and price lists. Every change increases the version, which the
-- client sends back with its next change to detect concurrent edits.
CREATE TABLE records (
  kind       TEXT    NOT NULL CHECK (kind IN ('settings', 'company', 'templates', 'priceLists')),
  id         TEXT    NOT NULL,
  data       TEXT    NOT NULL,
  version    INTEGER NOT NULL CHECK (version >= 1),
  created_at TEXT    NOT NULL,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at TEXT    NOT NULL,
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX records_kind_updated ON records (kind, updated_at);
CREATE INDEX records_kind_created ON records (kind, created_at);
`,
  },
];
