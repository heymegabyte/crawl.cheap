import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock the engine so scrape() never hits the network. Keep the REAL error classes so the
// route's `instanceof SsrfError / ActionError` branches still work. `vi.hoisted` gives the
// hoisted vi.mock factory a reference it can legally use.
const { scrapeMock } = vi.hoisted(() => ({ scrapeMock: vi.fn() }));
vi.mock('@fuegol/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@fuegol/engine')>();
  return { ...actual, scrape: scrapeMock };
});

import { SsrfError, ActionError } from '@fuegol/engine';
import scrapeRoute from '../src/routes/scrape';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';

const app = makeApp(scrapeRoute);

/** A minimal engine document the route will wrap in `{ success, data }`. */
function fakeDoc(url = 'https://example.com') {
  return {
    document: {
      url,
      markdown: '# Example\n\nHello world.',
      metadata: { statusCode: 200 },
    },
    strategy: 'http' as const,
  };
}

beforeEach(() => {
  scrapeMock.mockReset();
});

describe('POST /v2/scrape — auth gate', () => {
  it('401s an unauthenticated caller when demo mode is off', async () => {
    const res = await app.request('/v2/scrape', postJson({ url: 'https://example.com' }), authedEnvNoKeyHeader());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('BAD_REQUEST');
    expect(body.error).toMatch(/requires a fuegol\.ink API key/i);
    expect(scrapeMock).not.toHaveBeenCalled();
  });

  it('allows an authenticated caller (static admin key) through to the engine', async () => {
    scrapeMock.mockResolvedValue(fakeDoc());
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.url).toBe('https://example.com');
    expect(scrapeMock).toHaveBeenCalledTimes(1);
  });

  it('allows a keyless caller in demo mode', async () => {
    scrapeMock.mockResolvedValue(fakeDoc());
    const res = await app.request('/v2/scrape', postJson({ url: 'https://example.com' }), demoEnv());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

describe('POST /v2/scrape — input validation', () => {
  it('400s a missing url', async () => {
    const res = await app.request('/v2/scrape', postJson({}, authHeader), authedEnv());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('BAD_REQUEST');
    expect(body.error).toMatch(/url/i);
    expect(scrapeMock).not.toHaveBeenCalled();
  });

  it('400s a non-URL string for url', async () => {
    const res = await app.request('/v2/scrape', postJson({ url: 'not-a-url' }, authHeader), authedEnv());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('BAD_REQUEST');
    expect(Array.isArray(body.details)).toBe(true);
  });

  it('400s a wrong-typed field (formats must be an array)', async () => {
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com', formats: 'markdown' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
    expect(scrapeMock).not.toHaveBeenCalled();
  });

  it('400s malformed (non-JSON) body with INVALID_JSON code', async () => {
    const res = await app.request('/v2/scrape', postRaw('{not json', authHeader), authedEnv());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('BAD_REQUEST_INVALID_JSON');
    expect(scrapeMock).not.toHaveBeenCalled();
  });
});

describe('POST /v2/scrape — success shape + strategy header', () => {
  it('returns { success:true, data } and sets x-fuegol-strategy', async () => {
    scrapeMock.mockResolvedValue(fakeDoc('https://docs.example.org'));
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://docs.example.org', formats: ['markdown', 'html'] }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-fuegol-strategy')).toBe('http');
    const body = await res.json();
    expect(body).toMatchObject({ success: true });
    expect(body.data.markdown).toContain('Example');
    // The validated/defaulted request was forwarded to the engine.
    const forwarded = scrapeMock.mock.calls[0][0];
    expect(forwarded.url).toBe('https://docs.example.org');
  });
});

describe('POST /v2/scrape — error paths map to Firecrawl-compatible envelopes', () => {
  it('maps SsrfError → 400 unsafe_domain_blocked', async () => {
    scrapeMock.mockRejectedValue(new SsrfError('blocked private address'));
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('unsafe_domain_blocked');
  });

  it('maps ActionError → 400 SCRAPE_ACTION_ERROR', async () => {
    scrapeMock.mockRejectedValue(new ActionError('action failed'));
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SCRAPE_ACTION_ERROR');
  });

  it('maps a timeout message → 408 SCRAPE_TIMEOUT', async () => {
    scrapeMock.mockRejectedValue(new Error('request timed out'));
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(408);
    expect((await res.json()).code).toBe('SCRAPE_TIMEOUT');
  });

  it('maps an unknown error → 500 SCRAPE_ALL_ENGINES_FAILED', async () => {
    scrapeMock.mockRejectedValue(new Error('upstream exploded'));
    const res = await app.request(
      '/v2/scrape',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.code).toBe('SCRAPE_ALL_ENGINES_FAILED');
    expect(body.error).toMatch(/upstream exploded/);
  });
});

/** authed env but the request carries NO Authorization header → should 401. */
function authedEnvNoKeyHeader() {
  return authedEnv();
}
