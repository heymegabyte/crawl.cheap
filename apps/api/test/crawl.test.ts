import { describe, it, expect } from 'vitest';
import { SsrfError } from '@fuegol/engine';
import crawlRoute from '../src/routes/crawl';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';
import type { Env } from '../src/env';

const app = makeApp(crawlRoute);

/**
 * Build a fake CRAWL Durable Object namespace. `get()`/`idFromName()` are stubbed; the
 * returned stub's RPC methods are supplied per-test so no real DO (or network) runs.
 */
function fakeCrawlNamespace(stub: Record<string, unknown>): Env['CRAWL'] {
  return {
    idFromName: (_name: string) => ({ name: _name }),
    get: (_id: unknown) => stub,
  } as unknown as Env['CRAWL'];
}

function crawlEnv(stub: Record<string, unknown>, authed = true): Env {
  const base = authed ? authedEnv() : demoEnv();
  return { ...base, CRAWL: fakeCrawlNamespace(stub), SERVICE_ORIGIN: 'https://api.fuegol.ink' };
}

describe('POST /v2/crawl — auth gate', () => {
  it('401s unauthenticated caller when demo mode is off', async () => {
    // authed=true base → DEMO_MODE=false; no Authorization header is sent → 401.
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com' }),
      crawlEnv({ start: async () => {} }, true),
    );
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });
});

describe('POST /v2/crawl — binding + validation', () => {
  it('501s when the CRAWL DO binding is absent', async () => {
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com' }, authHeader),
      authedEnv(), // no CRAWL binding
    );
    expect(res.status).toBe(501);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/CRAWL Durable Object binding/i);
  });

  it('400s a missing url', async () => {
    let started = false;
    const res = await app.request(
      '/v2/crawl',
      postJson({}, authHeader),
      crawlEnv({
        start: async () => {
          started = true;
        },
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST');
    expect(started).toBe(false);
  });

  it('400s a non-URL url', async () => {
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'ftp:::bad' }, authHeader),
      crawlEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s an out-of-range limit (must be a positive int)', async () => {
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com', limit: -5 }, authHeader),
      crawlEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s malformed (non-JSON) body', async () => {
    const res = await app.request(
      '/v2/crawl',
      postRaw('not-json', authHeader),
      crawlEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST_INVALID_JSON');
  });
});

describe('POST /v2/crawl — success + start errors', () => {
  it('starts the crawl and returns { success, id, url }', async () => {
    const seen: unknown[] = [];
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com', limit: 25 }, authHeader),
      crawlEnv({
        start: async (req: unknown, id: unknown) => {
          seen.push({ req, id });
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(typeof body.id).toBe('string');
    expect(body.url).toBe(`https://api.fuegol.ink/v2/crawl/${body.id}`);
    expect(seen).toHaveLength(1);
  });

  it('maps a start-time SsrfError → 400 unsafe_domain_blocked', async () => {
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com' }, authHeader),
      crawlEnv({
        start: async () => {
          throw new SsrfError('crawl seed is a private address');
        },
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('unsafe_domain_blocked');
  });

  it('maps a generic start failure → 500 CRAWL_DENIAL', async () => {
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com' }, authHeader),
      crawlEnv({
        start: async () => {
          throw new Error('coordinator rejected');
        },
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.code).toBe('CRAWL_DENIAL');
    expect(body.error).toMatch(/coordinator rejected/);
  });
});

describe('GET /v2/crawl/:id — status', () => {
  it('404s when the DO reports no job', async () => {
    const res = await app.request('/v2/crawl/missing-id', undefined, crawlEnv({ status: async () => null }));
    expect(res.status).toBe(404);
    expect((await res.json()).success).toBe(false);
  });

  it('returns a normalized status payload with a paging `next` link', async () => {
    const res = await app.request(
      '/v2/crawl/job-123?skip=0',
      undefined,
      crawlEnv({
        status: async (_skip: number, _n: number) => ({
          status: 'scraping',
          total: 100,
          completed: 10,
          creditsUsed: 10,
          createdAt: '2026-01-01T00:00:00Z',
          nextOffset: 10,
          data: [],
        }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('scraping');
    expect(body.total).toBe(100);
    expect(body.completed).toBe(10);
    expect(body.next).toBe('https://api.fuegol.ink/v2/crawl/job-123?skip=10');
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('sets next:null when there is no further page', async () => {
    const res = await app.request(
      '/v2/crawl/job-done',
      undefined,
      crawlEnv({
        status: async () => ({
          status: 'completed',
          total: 5,
          completed: 5,
          createdAt: '2026-01-01T00:00:00Z',
          completedAt: '2026-01-01T00:01:00Z',
          nextOffset: null,
          data: [],
        }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.next).toBeNull();
    expect(body.completedAt).toBe('2026-01-01T00:01:00Z');
  });

  it('501s status when the CRAWL binding is absent', async () => {
    const res = await app.request('/v2/crawl/anything', undefined, authedEnv());
    expect(res.status).toBe(501);
  });
});

describe('GET /v2/crawl/active — placeholder enumeration', () => {
  it('returns an empty crawls list with an explanatory note', async () => {
    const res = await app.request('/v2/crawl/active', undefined, crawlEnv({}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.crawls).toEqual([]);
    expect(body.note).toMatch(/registry/i);
  });
});

describe('DELETE /v2/crawl/:id — cancel', () => {
  it('404s when the DO cannot find the job to cancel', async () => {
    const res = await app.request('/v2/crawl/nope', { method: 'DELETE' }, crawlEnv({ cancel: async () => false }));
    expect(res.status).toBe(404);
  });

  it('returns { status:cancelled } on success', async () => {
    const res = await app.request('/v2/crawl/job-1', { method: 'DELETE' }, crawlEnv({ cancel: async () => true }));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('cancelled');
  });
});
