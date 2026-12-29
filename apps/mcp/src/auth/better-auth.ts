/**
 * Better Auth runtime for the AUTHED MCP endpoint (`POST /api/mcp`).
 *
 * ADDITIVE and fully ISOLATED from everything else in crawl.cheap:
 *   - the keyless MCP (`/mcp`, `/v2/mcp*`) uses NO database and is untouched;
 *   - the API Worker's own bespoke multi-tenant auth (`auth_users`/`auth_sessions`
 *     in the separate `crawl-cheap` D1) is a different schema in a different
 *     database and is untouched.
 *
 * This Better Auth instance:
 *   - is mounted under its OWN base path `/api/mcp-auth/*` (see mcp-auth-login.ts);
 *   - stores into the standard Better Auth `auth_*` tables in the dedicated
 *     `crawl-cheap-auth` D1 (binding `DB`, see ./schema + migrations/0001);
 *   - exists only to establish the browser session that gates the OAuth 2.1
 *     authorize/consent screen for MCP clients.
 *
 * Mirrors pdf.kitchen/src/worker/auth/better-auth.ts (the estate reference) using
 * `betterAuth` directly over a drizzle(D1) adapter. Social providers are OPTIONAL:
 * each is wired only when its credentials are present, so an unconfigured provider
 * is simply absent (never a hard dependency). email+password is enabled so an
 * automated test (and a real user) can sign in without any third-party provider.
 */
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';
import { authSchema } from './schema';
import type { Env } from '../env';

/** The base path Better Auth serves its routes under — deliberately NOT a keyless MCP path. */
export const BETTER_AUTH_BASE_PATH = '/api/mcp-auth' as const;

/** The canonical production origin Better Auth signs sessions for (the OAuth issuer). */
const BASE_URL = 'https://crawl.cheap' as const;

/**
 * Build the Better Auth instance for a request's env. Cheap to construct per
 * request (no network/IO at construction). Returns the better-auth instance,
 * which exposes `.handler(request)` (the HTTP handler) and `.api.getSession(...)`.
 */
export function createAuth(env: Env) {
  const secret = env.BETTER_AUTH_SECRET ?? '';
  const db = drizzle(env.DB as D1Database, { schema: authSchema });
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {};
  const github =
    env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
      : {};
  return betterAuth({
    appName: 'crawl.cheap',
    baseURL: BASE_URL,
    basePath: BETTER_AUTH_BASE_PATH,
    secret,
    trustedOrigins: [BASE_URL],
    database: drizzleAdapter(db, { provider: 'sqlite', schema: authSchema }),
    // Enabled so a real user — and the integration test — can sign in with just an
    // email + password, no third-party provider required.
    emailAndPassword: { enabled: true },
    socialProviders: { ...google, ...github },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    advanced: { database: { generateId: () => crypto.randomUUID() } },
  });
}

export type CrawlCheapAuth = ReturnType<typeof createAuth>;
