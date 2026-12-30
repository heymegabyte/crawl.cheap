import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './worker.mjs';

const origin = 'https://crawl.cheap';

test('web liveness supports GET and HEAD and refuses writes', async () => {
  const get = await worker.fetch(new Request(origin + '/api/health'));
  assert.equal(get.status, 200);
  assert.match(get.headers.get('content-type'), /^application\/json/);
  assert.equal(get.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await get.json(), { ok: true, service: 'crawl-cheap-web' });
  const head = await worker.fetch(new Request(origin + '/api/health', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await worker.fetch(new Request(origin + '/api/health', { method: 'POST' }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('existing routes continue to use the asset binding', async () => {
  const request = new Request(origin + '/app/');
  const expected = new Response('assets');
  const actual = await worker.fetch(request, {
    ASSETS: {
      fetch(input) {
        assert.equal(input, request);
        return expected;
      },
    },
  });
  assert.equal(actual, expected);
});

test('the standard preview is the existing advertised PNG', () => {
  const load = (path) => readFileSync(new URL(path, import.meta.url));
  const preview = load('./public/og.png');
  assert.deepEqual(preview.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.deepEqual(preview, load('./public/assets/crawl-cheap-logo.png'));
});

test('forwards /mcp to the MCP service binding, not the asset binding', async () => {
  let mcpHit = null;
  const request = new Request(origin + '/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}',
  });
  const expected = new Response('{"jsonrpc":"2.0","id":1,"result":{}}');
  const actual = await worker.fetch(request, {
    MCP: {
      fetch(input) {
        mcpHit = new URL(input.url).pathname;
        return expected;
      },
    },
    ASSETS: {
      fetch() {
        throw new Error('assets must not be hit for /mcp');
      },
    },
  });
  assert.equal(actual, expected);
  assert.equal(mcpHit, '/mcp');
});

test('the homepage falls through to assets, never the MCP binding', async () => {
  const request = new Request(origin + '/');
  const expected = new Response('home');
  const actual = await worker.fetch(request, {
    ASSETS: {
      fetch(input) {
        assert.equal(input, request);
        return expected;
      },
    },
    MCP: {
      fetch() {
        throw new Error('MCP must not be hit for the homepage');
      },
    },
  });
  assert.equal(actual, expected);
});

test('/mcp fails closed with a 503 JSON-RPC error when the MCP binding is missing', async () => {
  const res = await worker.fetch(new Request(origin + '/mcp', { method: 'POST', body: '{}' }), {
    ASSETS: { fetch: () => new Response('ok') },
  });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, -32603);
});

// The OAuth 2.1 discovery + authorization-server + authed-MCP surface forwards to the
// MCP Worker so the CF MCP portal can discover + authenticate at the apex origin
// (https://crawl.cheap/mcp). These MUST stay in sync with run_worker_first in
// wrangler.jsonc. The MCP Worker is where these paths actually resolve (verified live
// at mcp.crawl.cheap) — the forward just makes them reachable at the apex too.
const OAUTH_FORWARDED = [
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server',
  '/authorize',
  '/authorize/consent',
  '/token',
  '/register',
  '/revoke',
  '/login',
  '/api/mcp',
  '/api/mcp-auth/sign-in/email',
  '/api/mcp-auth/callback/github',
  '/api/.well-known/mcp.json',
];

for (const path of OAUTH_FORWARDED) {
  test(`forwards OAuth/authed-MCP path ${path} to the MCP binding, not assets`, async () => {
    let mcpHit = null;
    const request = new Request(origin + path);
    const expected = new Response('from-mcp-worker');
    const actual = await worker.fetch(request, {
      MCP: {
        fetch(input) {
          mcpHit = new URL(input.url).pathname;
          return expected;
        },
      },
      ASSETS: {
        fetch() {
          throw new Error(`assets must not be hit for ${path}`);
        },
      },
    });
    assert.equal(actual, expected);
    assert.equal(mcpHit, path);
  });
}

// REGRESSION GUARD: the apex keeps serving its OWN static .well-known assets. These
// paths do NOT exist on the MCP Worker, so forwarding them would 404 them. They must
// fall through to the asset binding, never the MCP binding.
const STATIC_WELL_KNOWN = [
  '/.well-known/security.txt',
  '/.well-known/ai-plugin.json',
  '/.well-known/mcp.json',
  '/.well-known/agent-card.json',
  '/.well-known/agent.json',
];

for (const path of STATIC_WELL_KNOWN) {
  test(`static asset ${path} falls through to ASSETS, never the MCP binding`, async () => {
    const request = new Request(origin + path);
    const expected = new Response('static-asset');
    const actual = await worker.fetch(request, {
      ASSETS: {
        fetch(input) {
          assert.equal(input, request);
          return expected;
        },
      },
      MCP: {
        fetch() {
          throw new Error(`MCP must not be hit for static asset ${path}`);
        },
      },
    });
    assert.equal(actual, expected);
  });
}

for (const page of ['index.html', 'app/index.html']) {
  test(`${page} uses the shared cyan theme once after its local styles`, () => {
    const html = readFileSync(new URL(`./public/${page}`, import.meta.url), 'utf8');
    const links = html.match(/<link[^>]*href="\/theme-tools\.css(?:\?[^"]*)?"[^>]*>/g) ?? [];
    assert.equal(links.length, 1);
    assert.ok(html.indexOf(links[0]) > html.indexOf('</style>'));
    assert.match(html, /--cyan:\s*var\(--tt-cyan,\s*#00e5ff\)/);
  });
}

test('the short discovery index links readers to the full corpus', () => {
  const index = readFileSync(new URL('./public/llms.txt', import.meta.url), 'utf8');
  assert.match(index, /\[llms-full\.txt\]\(https:\/\/crawl\.cheap\/llms-full\.txt\)/);
  const corpus = readFileSync(new URL('./public/llms-full.txt', import.meta.url), 'utf8');
  assert.match(corpus, /## Firecrawl v2-compatible REST API/);
  assert.match(corpus, /https:\/\/api\.crawl\.cheap/);
});
