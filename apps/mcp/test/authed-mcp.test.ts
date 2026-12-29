/**
 * Authed MCP surface tests — proves crawl.cheap's `@theme.tools/mcp-auth` wiring
 * composes as a system, and that it is strictly ADDITIVE (the keyless `/mcp`
 * surface is unaffected). Three layers:
 *
 *  A) The FULL OAuth 2.1 flow against crawl.cheap's REAL adapted tool set
 *     (`crawl_cheap_info` + the full-profile `firecrawl_*` tools, reused via the
 *     adapter from ../src/tools) mounted exactly as the worker mounts them — AS
 *     routes (`createMcpOAuthRoutes`) + the `withMcpAuth` guard + the
 *     `@theme.tools/mcp-worker` server at `/api/mcp`:
 *       DCR → signed-out /authorize bounces to /login → signed-in /authorize serves
 *       consent (CSRF) → /authorize/consent → PKCE /token → a Bearer the guard
 *       accepts for the bound resource; a no-bearer /api/mcp is 401 + the RFC 9728
 *       WWW-Authenticate header; a consumed code is invalid_grant; a token for THIS
 *       resource is rejected for a DIFFERENT resource (RFC 8707 audience binding).
 *     The session is faked via a resolver (header `x-test-user`), exactly as the
 *     upstream @theme.tools/mcp-auth integration test does — the real app supplies
 *     the Better Auth session instead.
 *
 *  B) The REAL mounted app (`mountAuthedMcp` on the production Hono `app`) over a
 *     stub env: an unauthed `POST /api/mcp` is 401 + the discovery header, and the
 *     authed server card is served at `GET /api/.well-known/mcp.json`.
 *
 *  C) ADDITIVE guarantee: the keyless `/mcp` JSON-RPC surface + its keyless bare
 *     `/.well-known/oauth-protected-resource` PRM are UNCHANGED by the authed mount
 *     (no auth required, no 401, PRM still advertises api.crawl.cheap).
 *
 *  D) Discovery chain on the REAL app: the authed PRM is served at
 *     `/.well-known/oauth-protected-resource/mcp` (the resourceMetadataUrl target), and
 *     the bare `/.well-known/oauth-authorization-server` ASM is overridden to advertise
 *     the AUTHED self-AS (mcp.crawl.cheap endpoints) — the second hop a client makes.
 *
 * Mirrors pdf.kitchen/src/worker/routes/authed-mcp.test.ts (the estate reference)
 * but exercises crawl.cheap's own adapted tools + mount + keyless preservation.
 */
import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import { createMcpWorker, type McpTool as WorkerMcpTool } from '@theme.tools/mcp-worker';
import { createMcpOAuthRoutes, withMcpAuth, computePkceCodeChallenge } from '@theme.tools/mcp-auth';
import type {
  OAuthProviderStore,
  OAuthClientRecord,
  AuthCodeRecord,
  TokenRecord,
} from '@theme.tools/auth/oauth21-as';
import { app } from '../src/index';
import { mountAuthedMcp } from '../src/routes/authed-mcp';
import { listTools, toolError, type McpTool as CrawlMcpTool } from '../src/tools';
import type { Env } from '../src/env';

const ISSUER = 'https://mcp.crawl.cheap';
const RESOURCE = 'https://mcp.crawl.cheap/api/mcp';
const RESOURCE_METADATA_URL = 'https://mcp.crawl.cheap/.well-known/oauth-protected-resource/mcp';
const REDIRECT = 'https://client.example/cb';

/** A faithful in-memory OAuthProviderStore — consumeAuthCode is atomic (check-and-set on `used`). */
function memStore(): OAuthProviderStore {
  const clients = new Map<string, OAuthClientRecord>();
  const codes = new Map<string, AuthCodeRecord>();
  const tokens = new Map<string, TokenRecord>();
  return {
    async insertClient(r) {
      clients.set(r.clientId, r);
    },
    async getClient(id) {
      return clients.get(id) ?? null;
    },
    async insertAuthCode(r) {
      codes.set(r.codeHash, r);
    },
    async getAuthCode(h) {
      return codes.get(h) ?? null;
    },
    async consumeAuthCode(h) {
      const r = codes.get(h);
      if (!r || r.used) return false;
      codes.set(h, { ...r, used: true });
      return true;
    },
    async insertToken(r) {
      tokens.set(r.tokenHash, r);
    },
    async getToken(h) {
      return tokens.get(h) ?? null;
    },
    async revokeByClientAndAccount(cid, ak) {
      let n = 0;
      for (const [h, t] of tokens) {
        if (t.clientId === cid && t.accountUserKey === ak && t.revokedAt === null) {
          tokens.set(h, { ...t, revokedAt: Date.now() });
          n += 1;
        }
      }
      return n;
    },
    async revokeToken(h) {
      const t = tokens.get(h);
      if (t && t.revokedAt === null) tokens.set(h, { ...t, revokedAt: Date.now() });
    },
  };
}

/**
 * The SAME adapter the worker uses (mirrored locally so the harness exercises the
 * real reuse path without importing the private helper). Keeps the test honest: it
 * runs crawl.cheap's actual `firecrawl_*` handlers behind the authed server.
 */
function adaptCrawlTool(tool: CrawlMcpTool): WorkerMcpTool<Env> {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema as WorkerMcpTool['inputSchema'],
    async handler(args, ctx) {
      const auth = ctx.req.headers.get('authorization') ?? undefined;
      try {
        const output = await tool.handler((args ?? {}) as Record<string, unknown>, ctx.env, auth);
        const data = Array.isArray(output) ? { content: output } : output;
        return { ok: true as const, data };
      } catch (err) {
        const { text } = toolError(err);
        const isInvalidArgs = /invalid|required|must |provide exactly|blocked:/i.test(text);
        return { ok: false as const, code: isInvalidArgs ? -32602 : -32000, message: text };
      }
    },
  };
}

const infoTool: WorkerMcpTool<Env> = {
  name: 'crawl_cheap_info',
  description: 'Overview of the authenticated crawl.cheap MCP surface.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: () => ({ ok: true as const, data: { service: 'crawl.cheap (authed MCP)' } }),
};

/** The authed server built with crawl.cheap's REAL adapted tools (identical shape to authed-mcp.ts). */
function buildHarness(store: OAuthProviderStore): Hono {
  const app = new Hono();
  app.route(
    '/',
    createMcpOAuthRoutes({
      config: { issuer: ISSUER, resource: RESOURCE, resourceName: 'crawl.cheap', scopesSupported: ['mcp'] },
      store,
      // The Better Auth session, faked for the test (the real app returns
      // `createAuth(env).api.getSession(...)`). Header `x-test-user` == the signed-in user.
      resolveSession: async (c) => {
        const u = c.req.header('x-test-user');
        return u ? { accountUserKey: u, email: `${u}@test` } : null;
      },
      signInPath: '/login',
      csrfSecret: () => 'integration-test-secret',
    }),
  );
  app.use(
    '/api/mcp',
    withMcpAuth({
      store,
      resource: RESOURCE,
      issuer: ISSUER,
      requiredScope: 'mcp',
      resourceMetadataUrl: RESOURCE_METADATA_URL,
    }),
  );
  app.route(
    '/api',
    createMcpWorker({
      serverName: 'crawl.cheap (authed)',
      serverVersion: '0.1.0',
      endpoint: RESOURCE,
      tools: [infoTool, ...listTools('full').map(adaptCrawlTool)] as unknown as readonly WorkerMcpTool[],
    }),
  );
  return app;
}

describe('crawl.cheap authed MCP — full OAuth 2.1 flow over the real adapted tool set', () => {
  it('discovery metadata (RFC 9728 + RFC 8414) is served unauthenticated with CORS', async () => {
    const app = buildHarness(memStore());
    const prm = await app.request(new Request(`${ISSUER}/.well-known/oauth-protected-resource`));
    expect(prm.status).toBe(200);
    expect(prm.headers.get('access-control-allow-origin')).toBe('*');
    const prmBody = (await prm.json()) as { resource: string; authorization_servers: string[] };
    expect(prmBody.resource).toBe(RESOURCE);
    expect(prmBody.authorization_servers).toEqual([ISSUER]);

    const asm = await app.request(new Request(`${ISSUER}/.well-known/oauth-authorization-server`));
    expect(asm.status).toBe(200);
    const asmBody = (await asm.json()) as { issuer: string; code_challenge_methods_supported: string[] };
    expect(asmBody.issuer).toBe(ISSUER);
    expect(asmBody.code_challenge_methods_supported).toEqual(['S256']);
  });

  it('DCR → authorize(session) → consent → PKCE token → authed /api/mcp tools/list includes crawl tools', async () => {
    const store = memStore();
    const app = buildHarness(store);

    // 1. Dynamic Client Registration (RFC 7591).
    const reg = await app.request(
      new Request(`${ISSUER}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Test Client' }),
      }),
    );
    expect(reg.status).toBe(201);
    const { client_id } = (await reg.json()) as { client_id: string };
    expect(client_id).toBeTruthy();

    // 2. PKCE pair (RFC 7636).
    const verifier = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cMEEEEEEEEEE';
    const challenge = await computePkceCodeChallenge(verifier);
    const authUrl =
      `${ISSUER}/authorize?response_type=code&client_id=${client_id}` +
      `&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}` +
      `&code_challenge_method=S256&state=xyz`;

    // 3. Signed-OUT /authorize → 302 to /login with a return_to.
    const anon = await app.request(new Request(authUrl));
    expect(anon.status).toBe(302);
    expect(anon.headers.get('location') ?? '').toMatch(/\/login\?.*return_to=/);

    // 4. Signed-IN /authorize → 200 consent HTML carrying a CSRF token.
    const consent = await app.request(new Request(authUrl, { headers: { 'x-test-user': 'user_1' } }));
    expect(consent.status).toBe(200);
    const html = await consent.text();
    const csrf = (html.match(/name="csrf" value="([^"]+)"/) ?? [])[1];
    expect(csrf).toBeTruthy();

    // 5. Approve consent → 302 to redirect_uri?code=…&state=xyz.
    const form = new URLSearchParams({
      client_id,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      state: 'xyz',
      scope: '',
      resource: '',
      csrf: csrf as string,
      decision: 'approve',
    });
    const approved = await app.request(
      new Request(`${ISSUER}/authorize/consent`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-test-user': 'user_1' },
        body: form.toString(),
      }),
    );
    expect(approved.status).toBe(302);
    const loc = new URL(approved.headers.get('location') ?? '');
    expect(loc.searchParams.get('state')).toBe('xyz');
    const code = loc.searchParams.get('code');
    expect(code).toBeTruthy();

    // 6. Token exchange (authorization_code + PKCE) → an access token.
    const tok = await app.request(
      new Request(`${ISSUER}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: code as string,
          code_verifier: verifier,
          client_id,
          redirect_uri: REDIRECT,
        }).toString(),
      }),
    );
    expect(tok.status).toBe(200);
    const token = (await tok.json()) as { access_token: string; token_type: string; refresh_token: string };
    expect(token.token_type).toBe('Bearer');
    expect(token.access_token).toBeTruthy();
    expect(token.refresh_token).toBeTruthy();

    // 7. The guard accepts the audience-bound Bearer → tools/list exposes crawl.cheap's tools.
    const list = await app.request(
      new Request(RESOURCE, {
        method: 'POST',
        headers: { authorization: `Bearer ${token.access_token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    expect(list.status).toBe(200);
    const listJson = (await list.json()) as { result?: { tools?: { name: string }[] } };
    const names = (listJson.result?.tools ?? []).map((t) => t.name);
    expect(names).toContain('crawl_cheap_info');
    expect(names).toContain('firecrawl_scrape');
    expect(names).toContain('firecrawl_search');
    expect(names.length).toBeGreaterThan(5);

    // 8. No bearer → 401 + the RFC 9728 discovery header (the MCP auto-connect trigger).
    const no = await app.request(
      new Request(RESOURCE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      }),
    );
    expect(no.status).toBe(401);
    // The challenge points at the AUTHED resource PRM (resourceMetadataUrl), NOT the bare path.
    expect(no.headers.get('www-authenticate') ?? '').toBe(
      `Bearer resource_metadata="${RESOURCE_METADATA_URL}"`,
    );

    // 9. A token for THIS resource is rejected for a DIFFERENT resource (RFC 8707 audience binding).
    const crossApp = new Hono();
    crossApp.use(
      '/other',
      withMcpAuth({ store, resource: 'https://other.test/api/mcp', issuer: ISSUER, requiredScope: 'mcp' }),
    );
    crossApp.all('/other', (c) => c.json({ ok: true }));
    const cross = await crossApp.request(
      new Request('https://other.test/other', {
        method: 'POST',
        headers: { authorization: `Bearer ${token.access_token}` },
      }),
    );
    expect(cross.status).toBe(401);

    // 10. Reusing the consumed authorization code → invalid_grant (store-seam replay defense).
    const replay = await app.request(
      new Request(`${ISSUER}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: code as string,
          code_verifier: verifier,
          client_id,
          redirect_uri: REDIRECT,
        }).toString(),
      }),
    );
    expect(replay.status).toBe(400);
  });
});

describe('crawl.cheap authed MCP — the REAL mounted app (mountAuthedMcp on production app)', () => {
  /** Minimal stub env: the unauthed 401 path + the server card never query the DB. */
  function stubEnv(): Env {
    return { DB: {} as unknown as D1Database, BETTER_AUTH_SECRET: 'test-secret' } as unknown as Env;
  }
  function realApp(): Hono<{ Bindings: Env }> {
    const a = new Hono<{ Bindings: Env }>();
    mountAuthedMcp(a);
    return a;
  }

  it('unauthed POST /api/mcp → 401 + RFC 9728 WWW-Authenticate discovery header', async () => {
    const a = realApp();
    const res = await a.request(
      new Request(`${ISSUER}/api/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      {},
      stubEnv(),
    );
    expect(res.status).toBe(401);
    // The REAL worker passes resourceMetadataUrl → challenge points at the authed PRM.
    expect(res.headers.get('www-authenticate') ?? '').toBe(
      `Bearer resource_metadata="${RESOURCE_METADATA_URL}"`,
    );
  });

  it('GET /api/.well-known/mcp.json → the authed server card naming crawl.cheap + its tools', async () => {
    const a = realApp();
    const res = await a.request(new Request(`${ISSUER}/api/.well-known/mcp.json`), {}, stubEnv());
    expect(res.status).toBe(200);
    const serialized = JSON.stringify(await res.json());
    expect(serialized).toContain('crawl.cheap');
    expect(serialized).toContain('crawl_cheap_info');
    expect(serialized).toContain('firecrawl_scrape');
  });

  it('GET /.well-known/oauth-protected-resource/mcp (real mount) → PRM naming the /api/mcp resource', async () => {
    const a = realApp();
    const res = await a.request(
      new Request(`${ISSUER}/.well-known/oauth-protected-resource/mcp`),
      {},
      stubEnv(),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe(RESOURCE);
    expect(body.authorization_servers).toEqual([ISSUER]);
  });
});

describe('crawl.cheap authed MCP — ADDITIVE: keyless /mcp surface is UNCHANGED', () => {
  const KEYLESS_ENV = {} as Env; // firecrawl_find_tools is pure/in-memory — no bindings needed.

  it('keyless POST /mcp initialize still works (no auth, no 401) on the production app', async () => {
    const res = await app.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vitest', version: '1' } },
        }),
      },
      KEYLESS_ENV,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result?: { serverInfo?: { name?: string } } };
    expect(json.result?.serverInfo?.name).toBe('crawl.cheap');
  });

  it('keyless /mcp tools/list needs no bearer (still fully open)', async () => {
    const res = await app.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      },
      KEYLESS_ENV,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result?: { tools?: unknown[] }; error?: unknown };
    expect(json.error).toBeUndefined();
    expect((json.result?.tools ?? []).length).toBeGreaterThan(0);
  });

  it('keyless top-level /.well-known/oauth-protected-resource still advertises the external api.crawl.cheap AS (unchanged)', async () => {
    const res = await app.request('/.well-known/oauth-protected-resource', {}, { ...KEYLESS_ENV });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { authorization_servers: string[] };
    // The keyless metadata points at api.crawl.cheap (default when API_BASE unset) — NOT clobbered
    // by the authed mount (which serves its own PRM at /.well-known/oauth-protected-resource/mcp).
    expect(body.authorization_servers[0]).toContain('api.crawl.cheap');
  });
});

describe('crawl.cheap authed MCP — discovery chain on the REAL production app (index.ts mount)', () => {
  // A stub DB OBJECT is required (the authed sub-app is memoized in a WeakMap keyed by env.DB, and
  // WeakMap keys must be objects). createD1OAuthStore is IO-free at construction + the metadata
  // handlers are pure, so the stub is never queried.
  const REAL_ENV = { DB: {} as unknown as D1Database } as unknown as Env;

  it('authed PRM is served at /.well-known/oauth-protected-resource/mcp (resourceMetadataUrl target)', async () => {
    const res = await app.request('/.well-known/oauth-protected-resource/mcp', {}, { ...REAL_ENV });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe(RESOURCE);
    expect(body.authorization_servers).toEqual([ISSUER]);
  });

  it('bare /.well-known/oauth-authorization-server now serves the AUTHED self-AS (mcp.crawl.cheap endpoints) — the discovery second hop', async () => {
    const res = await app.request('/.well-known/oauth-authorization-server', {}, { ...REAL_ENV });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
    };
    // The authed override (mountAuthedAsMetadata, registered before the keyless handler) wins.
    expect(body.issuer).toBe(ISSUER);
    expect(body.authorization_endpoint).toBe(`${ISSUER}/authorize`);
    expect(body.token_endpoint).toBe(`${ISSUER}/token`);
    expect(body.registration_endpoint).toBe(`${ISSUER}/register`);
    // NOT the keyless external AS.
    expect(body.token_endpoint).not.toContain('api.crawl.cheap');
  });
});
