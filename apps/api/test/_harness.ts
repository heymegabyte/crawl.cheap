import { Hono } from 'hono';
import { principal, type Vars } from '../src/lib/auth';
import type { Env } from '../src/env';

/**
 * Minimal test harness: mount a single route sub-app behind the REAL `principal`
 * middleware (the same one production uses), under the production `/v2` prefix.
 *
 * This exercises the actual auth gate (demo vs authenticated vs 401) and the real
 * Zod request validation without the global credit-enforcement middleware (which is
 * a no-op unless `authed && keyId && DB` are all present — never the case here).
 *
 * External network (scrape/map/engine) and Durable Objects are injected or mocked by
 * each spec, so no spec ever touches a live network.
 */
export function makeApp(route: Hono<{ Bindings: Env; Variables: Vars }>) {
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();
  app.use('*', principal);
  const v2 = new Hono<{ Bindings: Env; Variables: Vars }>();
  v2.route('/', route);
  app.route('/v2', v2);
  return app;
}

/** A POST request with a JSON body. */
export function postJson(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

/** A POST request with a deliberately malformed (non-JSON) body. */
export function postRaw(raw: string, headers: Record<string, string> = {}): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: raw,
  };
}

/** Base demo-mode env: keyless callers are allowed (rate-limited). No data-plane bindings. */
export function demoEnv(overrides: Partial<Env> = {}): Env {
  return { DEMO_MODE: 'true', ...overrides } as Env;
}

/** Base no-demo env with a static admin key accepted via the `API_KEYS` secret. */
export const ADMIN_KEY = 'fgl_test_admin_key';
export function authedEnv(overrides: Partial<Env> = {}): Env {
  return { DEMO_MODE: 'false', API_KEYS: ADMIN_KEY, ...overrides } as Env;
}
export const authHeader = { authorization: `Bearer ${ADMIN_KEY}` };
