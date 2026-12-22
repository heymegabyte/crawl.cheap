import { describe, it, expect, beforeEach, vi } from 'vitest';

// The map route calls `mapSiteWithMeta` → { links, warning }. Mock it so no network runs;
// keep the real error classes for the `instanceof` branches.
const { mapMetaMock } = vi.hoisted(() => ({ mapMetaMock: vi.fn() }));
vi.mock('@crawlcheap/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@crawlcheap/engine')>();
  return { ...actual, mapSiteWithMeta: mapMetaMock };
});

import { SsrfError, UnsupportedSiteError } from '@crawlcheap/engine';
import mapRoute from '../src/routes/map';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';

const app = makeApp(mapRoute);

beforeEach(() => {
  mapMetaMock.mockReset();
});

describe('POST /v2/map — auth gate', () => {
  it('401s unauthenticated caller when demo mode is off', async () => {
    const res = await app.request('/v2/map', postJson({ url: 'https://example.com' }), authedEnv());
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
    expect(mapMetaMock).not.toHaveBeenCalled();
  });

  it('allows an authenticated caller through to the engine', async () => {
    mapMetaMock.mockResolvedValue({ links: [{ url: 'https://example.com/a' }] });
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    expect(mapMetaMock).toHaveBeenCalledTimes(1);
  });
});

describe('POST /v2/map — input validation', () => {
  it('400s a missing url', async () => {
    const res = await app.request('/v2/map', postJson({}, authHeader), authedEnv());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('BAD_REQUEST');
    expect(mapMetaMock).not.toHaveBeenCalled();
  });

  it('400s a non-URL url', async () => {
    const res = await app.request('/v2/map', postJson({ url: 'nope' }, authHeader), authedEnv());
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s an out-of-range limit (max 30000)', async () => {
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com', limit: 999999 }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
    expect(mapMetaMock).not.toHaveBeenCalled();
  });

  it('400s a bad sitemap enum value', async () => {
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com', sitemap: 'maybe' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s malformed (non-JSON) body', async () => {
    const res = await app.request('/v2/map', postRaw('<<<', authHeader), authedEnv());
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST_INVALID_JSON');
  });
});

describe('POST /v2/map — success shape', () => {
  it('returns { success:true, links } with an array of link objects', async () => {
    mapMetaMock.mockResolvedValue({
      links: [{ url: 'https://example.com/' }, { url: 'https://example.com/about', title: 'About' }],
    });
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com', limit: 50 }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.links)).toBe(true);
    expect(body.links).toHaveLength(2);
    expect(body.links[0].url).toBe('https://example.com/');
    // The validated request (with defaulted fields) is forwarded.
    expect(mapMetaMock.mock.calls[0][0].url).toBe('https://example.com');
  });

  it('surfaces an engine warning when present', async () => {
    mapMetaMock.mockResolvedValue({ links: [], warning: 'sitemap unavailable' });
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.links).toEqual([]);
    expect(body.warning).toBe('sitemap unavailable');
  });

  it('demo mode also reaches the engine and returns links', async () => {
    mapMetaMock.mockResolvedValue({ links: [] });
    const res = await app.request('/v2/map', postJson({ url: 'https://example.com' }), demoEnv());
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
  });
});

describe('POST /v2/map — error paths', () => {
  it('maps SsrfError → 400 unsafe_domain_blocked', async () => {
    mapMetaMock.mockRejectedValue(new SsrfError('private host blocked'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('unsafe_domain_blocked');
  });

  it('maps UnsupportedSiteError → 403 UNSUPPORTED_SITE', async () => {
    mapMetaMock.mockRejectedValue(new UnsupportedSiteError('site not supported'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('UNSUPPORTED_SITE');
  });

  it('maps a timeout → 408 MAP_TIMEOUT', async () => {
    mapMetaMock.mockRejectedValue(new Error('aborted: signal timeout'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(408);
    expect((await res.json()).code).toBe('MAP_TIMEOUT');
  });

  it('maps an unknown error → 500 MAP_FAILED', async () => {
    mapMetaMock.mockRejectedValue(new Error('discovery crashed'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.code).toBe('MAP_FAILED');
    expect(body.error).toMatch(/discovery crashed/);
  });
});
