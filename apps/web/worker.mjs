const healthHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/health') {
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
