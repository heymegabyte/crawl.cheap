-- ADDITIVE: Better Auth + MCP OAuth 2.1 tables for the AUTHED MCP endpoint
-- (`POST /api/mcp`) served by the crawl-cheap-mcp Worker. Everything here is
-- `CREATE ... IF NOT EXISTS` — it never drops or alters an existing table.
--
-- This runs against the DEDICATED `crawl-cheap-auth` D1 (binding `DB` in
-- apps/mcp/wrangler.jsonc), isolated from the API Worker's `crawl-cheap` DB.
-- The keyless `/mcp` (+ `/v2/mcp*`) surface uses NO database and is untouched;
-- the API Worker's own bespoke multi-tenant `auth_users`/`auth_sessions` schema
-- (apps/api/migrations/0006) lives in a different database and is unaffected.
--
-- Block 1 — the four standard Better Auth tables (shape mirrors the estate
-- Better Auth reference — oneprompt.site / pdf.kitchen — singular `auth_*`
-- names; drizzle schema in src/auth/schema.ts), minus the two-factor table.
-- Block 2 — the MCP OAuth Authorization-Server store, verbatim from
-- `@theme.tools/mcp-auth` `OAUTH_MCP_SCHEMA_SQL` (clients + auth codes + tokens).

PRAGMA foreign_keys = ON;

-- ── Block 1: Better Auth core tables ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS auth_user (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_session (
  id TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES auth_user(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_account (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES auth_user(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_session_user ON auth_session(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_account_user ON auth_account(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_verification_identifier ON auth_verification(identifier);

-- ── Block 2: MCP OAuth 2.1 Authorization-Server store ─────────────────────────
-- (verbatim from @theme.tools/mcp-auth OAUTH_MCP_SCHEMA_SQL)
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id     TEXT PRIMARY KEY,
  redirect_uris TEXT NOT NULL,
  client_name   TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_auth_codes (
  code_hash        TEXT PRIMARY KEY,
  client_id        TEXT NOT NULL,
  redirect_uri     TEXT NOT NULL,
  code_challenge   TEXT NOT NULL,
  account_user_key TEXT NOT NULL,
  resource         TEXT NOT NULL,
  scope            TEXT NOT NULL,
  expires_at       INTEGER NOT NULL,
  used             INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash       TEXT PRIMARY KEY,
  kind             TEXT NOT NULL,
  account_user_key TEXT NOT NULL,
  client_id        TEXT NOT NULL,
  resource         TEXT NOT NULL,
  scope            TEXT NOT NULL,
  expires_at       INTEGER NOT NULL,
  revoked_at       INTEGER
);

CREATE INDEX IF NOT EXISTS idx_oauth_tokens_grant ON oauth_tokens(client_id, account_user_key);
CREATE INDEX IF NOT EXISTS idx_oauth_auth_codes_expires ON oauth_auth_codes(expires_at);
