const healthHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/**
 * Paths the apex (crawl.cheap) forwards to the MCP Worker (crawl-cheap-mcp) so the
 * FULL OAuth 2.1 discovery + authorization-server + authed-MCP surface resolves at
 * THIS origin — the one the Cloudflare MCP portal connects to (`https://crawl.cheap/mcp`,
 * per the registry SSOT). The authed OAuth surface itself lives on the MCP Worker (its
 * custom domain `mcp.crawl.cheap`); forwarding these paths makes the portal's discovery
 * + manual-authenticate flow work at the apex without the portal needing to know the
 * `mcp.crawl.cheap` host. The MCP Worker's authed metadata is self-AS (issuer
 * `https://mcp.crawl.cheap`), so the advertised authorization_servers/endpoints resolve
 * at that reachable origin — self-consistent either way.
 *
 * SCOPED, not a blanket `/.well-known/*`: the apex keeps serving its OWN static
 * `/.well-known/{security.txt,ai-plugin.json,mcp.json,agent-card.json,agent.json}` assets
 * (which do NOT exist on the MCP Worker). Only the OAuth-owned discovery docs are
 * forwarded. `/mcp` stays keyless-readable (the MCP Worker answers 200, no challenge).
 */
const OAUTH_EXACT = new Set([
  '/.well-known/oauth-protected-resource', // RFC 9728 keyless PRM
  '/.well-known/oauth-protected-resource/mcp', // RFC 9728 authed PRM (resourceMetadataUrl target)
  '/.well-known/oauth-authorization-server', // RFC 8414 authed self-AS metadata
  '/authorize', // OAuth 2.1 authorize (browser GET → login/consent)
  '/authorize/consent', // consent POST
  '/token', // token endpoint
  '/register', // dynamic client registration (DCR)
  '/revoke', // token revocation
  '/login', // Better Auth sign-in page the authorize endpoint bounces to
  '/api/mcp', // the guarded authed MCP endpoint (401 + WWW-Authenticate when unauth)
  '/api/.well-known/mcp.json', // authed MCP server card
]);

function forwardsToMcp(pathname) {
  // Keyless MCP surface (unchanged).
  if (pathname === '/mcp' || pathname.startsWith('/mcp/')) return true;
  // OAuth 2.1 AS + authed-MCP surface served by the MCP Worker.
  if (OAUTH_EXACT.has(pathname)) return true;
  // Better Auth handler routes (sign-in/callback/etc.) under /api/mcp-auth/*.
  if (pathname === '/api/mcp-auth' || pathname.startsWith('/api/mcp-auth/')) return true;
  return false;
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);

    // Forward the keyless MCP surface AND the full OAuth 2.1 discovery +
    // authorization-server + authed-MCP surface verbatim to the production MCP Worker
    // (crawl-cheap-mcp) over a same-zone service binding — no public hop. This makes
    // https://crawl.cheap/mcp (keyless) + the OAuth discovery/authorize/token/etc. all
    // resolve at the apex that the CF MCP portal connects to. (run_worker_first in
    // wrangler.jsonc must list these same paths; everything else serves static assets.)
    if (forwardsToMcp(pathname)) {
      if (!env.MCP) {
        return Response.json(
          { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'MCP binding unavailable' } },
          { status: 503, headers: { 'cache-control': 'no-store' } },
        );
      }
      return env.MCP.fetch(request);
    }

    if (pathname !== '/api/health') {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {
        status: 405,
        headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' },
      });
    }
    return new Response(
      request.method === 'HEAD' ? null : JSON.stringify({ ok: true, service: 'crawl-cheap-web' }),
      { headers: healthHeaders },
    );
  },
};
