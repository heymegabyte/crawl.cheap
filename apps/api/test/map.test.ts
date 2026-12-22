import { describe, it, expect, beforeEach, vi } from 'vitest';

const { mapSiteMock } = vi.hoisted(() => ({ mapSiteMock: vi.fn() }));
vi.mock('@fuegol/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@fuegol/engine')>();
  return { ...actual, mapSite: mapSiteMock };
});

import { SsrfError } from '@fuegol/engine';
import mapRoute from '../src/routes/map';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';

const app = makeApp(mapRoute);

beforeEach(() => {
  mapSiteMock.mockReset();
});

describe('POST /v2/map — auth gate', () => {
  it('401s unauthenticated caller when demo mode is off', async () => {
    const res = await app.request('/v2/map', postJson({ url: 'https://example.com' }), authedEnv());
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
    expect(mapSiteMock).not.toHaveBeenCalled();
  });

  it('allows an authenticated caller through to the engine', async () => {
    mapSiteMock.mockResolvedValue([{ url: 'https://example.com/a' }]);
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    expect(mapSiteMock).toHaveBeenCalledTimes(1);
  });
});

describe('POST /v2/map — input validation', () => {
  it('400s a missing url', async () => {
    const res = await app.request('/v2/map', postJson({}, authHeader), authedEnv());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('BAD_REQUEST');
    expect(mapSiteMock).not.toHaveBeenCalled();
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
    expect(mapSiteMock).not.toHaveBeenCalled();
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
  it('returns { success:true, links, id } with an array of link objects', async () => {
    mapSiteMock.mockResolvedValue([
      { url: 'https://example.com/' },
      { url: 'https://example.com/about', title: 'About' },
    ]);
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
    expect(typeof body.id).toBe('string');
    expect(body.id.length).toBeGreaterThan(0);
    // The validated request (with defaulted fields) is forwarded.
    expect(mapSiteMock.mock.calls[0][0].url).toBe('https://example.com');
  });

  it('demo mode also reaches the engine and returns links', async () => {
    mapSiteMock.mockResolvedValue([]);
    const res = await app.request('/v2/map', postJson({ url: 'https://example.com' }), demoEnv());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.links).toEqual([]);
  });
});

describe('POST /v2/map — error paths', () => {
  it('maps SsrfError → 400 unsafe_domain_blocked', async () => {
    mapSiteMock.mockRejectedValue(new SsrfError('private host blocked'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('unsafe_domain_blocked');
  });

  it('maps a timeout → 408 MAP_TIMEOUT', async () => {
    mapSiteMock.mockRejectedValue(new Error('aborted: signal timeout'));
    const res = await app.request(
      '/v2/map',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(408);
    expect((await res.json()).code).toBe('MAP_TIMEOUT');
  });

  it('maps an unknown error → 500 MAP_FAILED', async () => {
    mapSiteMock.mockRejectedValue(new Error('discovery crashed'));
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
