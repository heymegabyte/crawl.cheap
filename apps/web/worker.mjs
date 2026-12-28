const healthHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);

    // Forward /mcp + /mcp/* verbatim to the production MCP Worker
    // (crawl-cheap-mcp) over a same-zone service binding, so the conformant
    // remote MCP at https://mcp.crawl.cheap/v2/mcp is ALSO reachable at
    // https://crawl.cheap/mcp without a public hop. (run_worker_first routes
    // only these paths here; everything else serves static assets.)
    if (pathname === '/mcp' || pathname.startsWith('/mcp/')) {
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
