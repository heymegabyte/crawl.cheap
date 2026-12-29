/**
 * AUTHED MCP surface for crawl.cheap — the OAuth-2.1-protected sibling of the
 * public keyless MCP (`/mcp`, `/v2/mcp`, `/v2/mcp-search`, `/v2/mcp-keyless`,
 * which all stay UNTOUCHED). It wires the shared estate host layer
 * `@theme.tools/mcp-auth` (a D1-backed OAuthProviderStore + the full
 * `/.well-known` + DCR + authorize/consent + token + revoke route set + the
 * `withMcpAuth` bearer guard) around a second `@theme.tools/mcp-worker` server,
 * and gates it with the Better Auth session established at `/api/mcp-auth/*`
 * (see `../auth/better-auth.ts`).
 *
 * Everything here is ADDITIVE. The authed MCP endpoint ends up at `POST /api/mcp`
 * and its discovery card at `GET /api/.well-known/mcp.json`. The AS OAuth routes
 * (`/register`, `/authorize`, `/authorize/consent`, `/token`, `/revoke`, `/login`)
 * are authed-only and do not exist on the keyless worker. The resource-scoped
 * Protected-Resource-Metadata is served at
 * `/.well-known/oauth-protected-resource/mcp` so it does NOT clobber the keyless
 * worker's existing top-level `/.well-known/oauth-protected-resource` +
 * `/.well-known/oauth-authorization-server` metadata (which keep advertising the
 * external api.crawl.cheap AS for the keyless Firecrawl-compat flow).
 *
 * Tools are REUSED verbatim from the keyless server (`TOOLS` / `listTools('full')`
 * from `../tools`) via a thin adapter that maps crawl.cheap's internal `McpTool`
 * contract (`handler(args, env, auth?) => McpContent`) onto `@theme.tools/mcp-worker`'s
 * `McpTool` contract (`handler(args, { env, req }) => McpToolResult`). No crawl tool
 * logic is reimplemented — the adapter pulls the bearer off the request and hands it
 * to the existing handler, so a tool runs identically whether invoked keyless or authed.
 *
 * Construction detail: the OAuth store + AS routes + guard need `env.DB`, which only
 * exists per request. They are pure (no IO at construction), so the whole authed
 * sub-app is built once per isolate and memoized on the D1 binding
 * (`WeakMap<D1Database, Hono>`); the main app delegates every authed path to it.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  createMcpWorker,
  type McpTool as WorkerMcpTool,
  type McpToolContext,
  type McpToolResult,
} from '@theme.tools/mcp-worker';
import { createD1OAuthStore, createMcpOAuthRoutes, withMcpAuth } from '@theme.tools/mcp-auth';
import { createAuth } from '../auth/better-auth';
import { listTools, toolError, type McpTool as CrawlMcpTool } from '../tools';
import type { Env } from '../env';

/**
 * Canonical public identity of the authed surface. Per the estate convention these
 * are the apex `crawl.cheap` URLs (matching the keyless worker's advertised
 * `serverInfo` + the pdf.kitchen reference). The crawl-cheap-mcp Worker runs at
 * `mcp.crawl.cheap`; for these apex URLs to resolve in production the apex Worker
 * (`apps/web/worker.mjs`) must forward the authed paths below to this Worker — a
 * one-line route addition tracked in the build REPORT.
 */
const ISSUER = 'https://crawl.cheap' as const;
const RESOURCE = 'https://crawl.cheap/api/mcp' as const;

/** A per-request Variables map so the `withMcpAuth` guard can stash the resolved identity. */
interface AuthedVars {
  mcpAuth?: {
    accountUserKey: string;
    scope: string;
    clientId: string | null;
    credential: string;
  };
}

/**
 * Adapt one crawl.cheap `McpTool` (handler `(args, env, auth?) => McpContent`) to a
 * `@theme.tools/mcp-worker` `McpTool` (handler `(args, { env, req }) => McpToolResult`).
 * The bearer is pulled off the inbound request's Authorization header and forwarded to
 * the existing handler (so authed crawl tools hit the caller's key + credit ledger when
 * one is presented — the OAuth access token itself is not a REST API key, so the ledger
 * path simply runs keyless unless a legacy key is also sent). Thrown errors are mapped
 * to a JSON-RPC failure via the existing `toolError`; a thrown validation error becomes
 * `-32602` (invalid params) so clients get the right code.
 */
function adaptCrawlTool(tool: CrawlMcpTool): WorkerMcpTool<Env> {
  return {
    name: tool.name,
    description: tool.description,
    // crawl.cheap schemas are all `{ type: 'object', ... }` — safe to assert the loose shape.
    inputSchema: tool.inputSchema as WorkerMcpTool['inputSchema'],
    async handler(args: unknown, ctx: McpToolContext<Env>): Promise<McpToolResult> {
      const auth = ctx.req.headers.get('authorization') ?? undefined;
      try {
        const output = await tool.handler((args ?? {}) as Record<string, unknown>, ctx.env, auth);
        // crawl handlers return either a bare `McpContent` array or `{ content, structuredContent }`.
        // Preserve both in `structuredContent` (mcp-worker wraps `data` via toolContent: a JSON text
        // node + `structuredContent: data`), so content-aware MCP clients see the real payload.
        const data = Array.isArray(output) ? { content: output } : output;
        return { ok: true, data };
      } catch (err) {
        const { text } = toolError(err);
        // A validation/invalid-argument failure maps to -32602; everything else to -32000.
        const isInvalidArgs = /invalid|required|must |provide exactly|blocked:/i.test(text);
        return { ok: false, code: isInvalidArgs ? -32602 : -32000, message: text };
      }
    },
  };
}

/** An authed-only overview tool so `tools/list` always has a self-describing entry. */
const infoTool: WorkerMcpTool<Env> = {
  name: 'crawl_cheap_info',
  description:
    'Overview of the authenticated crawl.cheap MCP surface: the same Firecrawl-compatible ' +
    'web-data tools as the keyless server, behind per-user OAuth 2.1 so an MCP client connects ' +
    'as a signed-in account.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: (): McpToolResult => ({
    ok: true,
    data: {
      service: 'crawl.cheap (authed MCP)',
      resource: RESOURCE,
      issuer: ISSUER,
      transport: 'Streamable HTTP (stateless JSON-RPC 2.0)',
      keylessEquivalent: 'https://crawl.cheap/mcp',
      note:
        'All full-profile firecrawl_* tools are exposed here, identical to the keyless server, ' +
        'but require an OAuth 2.1 Bearer (your MCP client discovers the AS from the 401 challenge).',
    },
  }),
};

/** The tools the authed server exposes — the full-profile crawl tools, adapted, + an info tool. */
const AUTHED_TOOLS: readonly WorkerMcpTool<Env>[] = [
  infoTool,
  ...listTools('full').map(adaptCrawlTool),
];

/**
 * The guarded JSON-RPC MCP server. Mounted under `/api` so its endpoint is
 * `POST /api/mcp` and its card is `GET /api/.well-known/mcp.json`. Pure config,
 * identical across requests, so it is built once at module load.
 */
const authedMcpWorker = createMcpWorker({
  serverName: 'crawl.cheap (authed)',
  serverVersion: '0.1.0',
  description:
    'OAuth-2.1-protected MCP server for crawl.cheap — the same Firecrawl-compatible web-data ' +
    'tools as the public server, behind per-user OAuth so an MCP client connects as a signed-in account.',
  endpoint: RESOURCE,
  instructions:
    'This is the authenticated crawl.cheap MCP surface. Connect via OAuth (your MCP client discovers ' +
    'the authorization server from the 401 challenge). Call crawl_cheap_info for an overview, then use ' +
    'the firecrawl_* tools (scrape, map, search, crawl, extract, parse, …) exactly as on the keyless ' +
    'server at https://crawl.cheap/mcp — which exposes the same tools without sign-in.',
  tools: AUTHED_TOOLS as unknown as readonly WorkerMcpTool[],
});

/** Build the complete authed sub-app for a given env (AS routes → guard → worker). */
function buildAuthedApp(env: Env): Hono<{ Bindings: Env; Variables: AuthedVars }> {
  const store = createD1OAuthStore(env.DB as D1Database);
  const sub = new Hono<{ Bindings: Env; Variables: AuthedVars }>();

  // OAuth 2.1 Authorization Server (discovery + DCR + authorize/consent + token +
  // revoke). The consent screen is gated on the Better Auth session (cookie).
  sub.route(
    '/',
    createMcpOAuthRoutes<{ Bindings: Env }>({
      config: {
        issuer: ISSUER,
        resource: RESOURCE,
        resourceName: 'crawl.cheap',
        scopesSupported: ['mcp'],
      },
      store,
      resolveSession: async (c) => {
        const session = await createAuth(c.env as Env).api.getSession({ headers: c.req.raw.headers });
        const user = session?.user;
        return user?.id ? { accountUserKey: user.id, email: user.email ?? undefined } : null;
      },
      signInPath: '/login',
      csrfSecret: (c) => (c.env as Env).BETTER_AUTH_SECRET ?? ISSUER,
    }),
  );

  // Bearer guard — audience-bound to the `/api/mcp` resource + requires the `mcp`
  // scope. Mounted BEFORE the MCP worker so it intercepts `/api/mcp` and rejects
  // anything unauthenticated with 401 + the RFC 9728 WWW-Authenticate header.
  sub.use('/api/mcp', withMcpAuth({ store, resource: RESOURCE, issuer: ISSUER, requiredScope: 'mcp' }));

  // The guarded JSON-RPC endpoint + authed server card, under `/api`.
  sub.route('/api', authedMcpWorker);

  return sub;
}

/** Memoize the authed sub-app per D1 binding (stable per isolate; no IO at build). */
const appByDb = new WeakMap<D1Database, Hono<{ Bindings: Env; Variables: AuthedVars }>>();
function authedAppFor(env: Env): Hono<{ Bindings: Env; Variables: AuthedVars }> {
  const db = env.DB as D1Database;
  let sub = appByDb.get(db);
  if (!sub) {
    sub = buildAuthedApp(env);
    appByDb.set(db, sub);
  }
  return sub;
}

/**
 * The authed-MCP path prefixes the main app delegates to the per-env sub-app.
 *
 * Deliberately EXCLUDES the bare top-level `/.well-known/oauth-protected-resource` and
 * `/.well-known/oauth-authorization-server`: the keyless worker already serves those
 * (advertising the external api.crawl.cheap AS for the keyless flow) and must keep
 * doing so. The authed resource's own metadata is reachable at the resource-suffixed
 * `/.well-known/oauth-protected-resource/mcp` (served by createMcpOAuthRoutes) + the
 * authed server card at `/api/.well-known/mcp.json`.
 */
const AUTHED_PATHS = [
  '/.well-known/oauth-protected-resource/mcp',
  '/register',
  '/authorize',
  '/authorize/consent',
  '/token',
  '/revoke',
  '/login',
  '/api/mcp-auth/*',
  '/api/mcp',
  '/api/.well-known/mcp.json',
] as const;

/**
 * Mounts the authed MCP surface onto the main worker app. Call once from `index.ts`
 * (after the keyless routes are registered, so first-match preserves the keyless
 * top-level discovery metadata). Delegates each authed path to the per-env sub-app
 * (built lazily), which runs the OAuth AS + bearer guard + MCP worker. Nothing here
 * touches the keyless `/mcp`, `/v2/mcp*`, or the keyless `/.well-known/*` metadata.
 */
export function mountAuthedMcp<E extends { Bindings: Env }>(app: Hono<E>): void {
  const delegate = (c: Context<E>) => {
    // `c.executionCtx` throws when the host didn't supply one (e.g. unit tests via
    // `app.request()`); the sub-app's `fetch(req, env, ctx?)` accepts `undefined`.
    let exec: Context<E>['executionCtx'] | undefined;
    try {
      exec = c.executionCtx;
    } catch {
      exec = undefined;
    }
    return authedAppFor(c.env as unknown as Env).fetch(c.req.raw, c.env as unknown as Env, exec);
  };
  for (const path of AUTHED_PATHS) {
    app.all(path, (c) => delegate(c));
  }
}
