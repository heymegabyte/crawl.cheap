import { describe, it, expect } from 'vitest';
import { SsrfError } from '@crawlcheap/engine';
import crawlRoute from '../src/routes/crawl';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';
import type { Env } from '../src/env';

const app = makeApp(crawlRoute);

// A real UUID for :id routes (the route calls assertUuidOrFail).
const JOB_UUID = '11111111-2222-4333-8444-555555555555';
// The static-admin principal (API_KEYS) resolves to teamId "env-admin"; the crawl GET
// ownership check compares runner.getOwner() against that teamId.
const OWNER_TEAM = 'env-admin';

/**
 * Build a fake CRAWL Durable Object namespace. `getCrawlRunner` delegates to this stub's
 * RPC methods when `env.CRAWL` is present, so no real DO (or network) ever runs.
 */
function fakeCrawlNamespace(stub: Record<string, unknown>): Env['CRAWL'] {
  return {
    idFromName: (name: string) => ({ name }),
    get: () => stub,
  } as unknown as Env['CRAWL'];
}

function crawlEnv(stub: Record<string, unknown>, base: Env = authedEnv()): Env {
  return {
    ...base,
    CRAWL: fakeCrawlNamespace(stub),
    SERVICE_ORIGIN: 'https://api.crawl.cheap',
  };
}

describe('POST /v2/crawl — auth gate', () => {
  it('401s unauthenticated caller when demo mode is off', async () => {
    // authedEnv base → DEMO_MODE=false; no Authorization header is sent → 401.
    const res = await app.request(
      '/v2/crawl',
      postJson({ url: 'https://example.com' }),
      crawlEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });
});

describe('POST /v2/crawl — validation', () => {
  it('400s a missing url', async () => {
    let started = false;
    const res = await app.request(
      '/v2/crawl',
      postJson({}, authHeader),
      crawlEnv({
        start: async () => {
          started = true;
        },
        getOwner: async () => OWNER_TEAM,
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
    expect(body.url).toBe(`https://api.crawl.cheap/v2/crawl/${body.id}`);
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
  it('400s a non-UUID job id', async () => {
    const res = await app.request(
      '/v2/crawl/not-a-uuid',
      { headers: authHeader },
      crawlEnv({ getOwner: async () => OWNER_TEAM, status: async () => null }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST');
  });

  it('404s when the DO reports no job', async () => {
    const res = await app.request(
      `/v2/crawl/${JOB_UUID}`,
      { headers: authHeader },
      crawlEnv({ getOwner: async () => OWNER_TEAM, status: async () => null }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).success).toBe(false);
  });

  it('404s when the job is owned by another team', async () => {
    const res = await app.request(
      `/v2/crawl/${JOB_UUID}`,
      { headers: authHeader },
      crawlEnv({ getOwner: async () => 'someone-else', status: async () => ({}) }),
    );
    expect(res.status).toBe(404);
  });

  it('returns a normalized status payload with a paging `next` link', async () => {
    const res = await app.request(
      `/v2/crawl/${JOB_UUID}?skip=0`,
      { headers: authHeader },
      crawlEnv({
        getOwner: async () => OWNER_TEAM,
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
    expect(body.id).toBe(JOB_UUID);
    expect(body.status).toBe('scraping');
    expect(body.total).toBe(100);
    expect(body.completed).toBe(10);
    expect(body.next).toBe(`https://api.crawl.cheap/v2/crawl/${JOB_UUID}?skip=10`);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('sets next:null when there is no further page', async () => {
    const res = await app.request(
      `/v2/crawl/${JOB_UUID}`,
      { headers: authHeader },
      crawlEnv({
        getOwner: async () => OWNER_TEAM,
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
});

describe('DELETE /v2/crawl/:id — cancel', () => {
  it('returns { status:cancelled } on success', async () => {
    const res = await app.request(
      `/v2/crawl/${JOB_UUID}`,
      { method: 'DELETE', headers: authHeader },
      crawlEnv({ getOwner: async () => OWNER_TEAM, cancel: async () => true }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('cancelled');
  });
});
