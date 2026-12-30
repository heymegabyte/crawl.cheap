import { Hono } from 'hono';
import { afterEach, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Vars } from '../src/lib/auth';
import scrape from '../src/routes/scrape';
import v1 from '../src/routes/v1';
import { cacheKey } from '../src/lib/cache';
import { recentScrapeJobs } from '../src/lib/local-jobs';

afterEach(() => vi.restoreAllMocks());

async function scrapeFixture(
  head: string,
  header: string,
  formats: string[],
  version: 'v1' | 'v2' = 'v2',
  bindings: Env = { FIRECRAWL_V2_REVISION: '2026-12-12' },
) {
  const url = 'https://example.test/fixture';
  const fetchPage = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    expect(String(input)).toBe(url);
    return new Response(
      `<html><head><title>Fixture</title>${head}</head>
       <body><header>${header}</header>
       <main><h1>Fixture</h1><p>${'Fixture content for local extraction. '.repeat(20)}</p></main></body></html>`,
      { headers: { 'content-type': 'text/html' } },
    );
  });
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();
  app.use('*', async (c, next) => {
    c.set('principal', { authed: true, mode: 'authenticated', teamId: 'fixture-team' });
    await next();
  });
  app.route('/v2', scrape);
  app.route('/v1', v1);
  const result = await app.request(
    `/${version}/scrape`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, formats }),
    },
    bindings,
  );
  expect(fetchPage).toHaveBeenCalledOnce();
  expect(result.status).toBe(200);
  return result.json();
}

it('returns observed branding image metadata from the scrape endpoint', async () => {
  const result = await scrapeFixture(
    '<meta property="og:site_name" content="Fixture Brand">',
    '<a href="/brand"><img src="/logo.svg" alt="Fixture Logo"></a>',
    ['branding'],
  );
  expect(result).toMatchObject({
    success: true,
    data: {
      branding: {
        brandName: 'Fixture Brand',
        logo: 'https://example.test/logo.svg',
        images: {
          logo: 'https://example.test/logo.svg',
          logoHref: 'https://example.test/brand',
          logoAlt: 'Fixture Logo',
        },
      },
    },
  });
});

it('extracts product information before HTML sanitization removes metadata', async () => {
  const result = await scrapeFixture(
    '<script type="application/ld+json">{"@type":"Product","name":"Fixture model","offers":{"@type":"Offer","price":"15"}}</script>',
    '',
    ['product'],
  );
  expect(result).toMatchObject({
    success: true,
    data: {
      product: {
        title: 'Fixture model',
        url: 'https://example.test/fixture',
        variants: [{ price: { amount: 15 }, availability: { inStock: null } }],
      },
    },
  });
});

it('keeps old product cache entries out of fresh and lockdown responses', async () => {
  const url = 'https://example.test/product';
  const formats = ['product'];
  const oldKey = await cacheKey(url, { formats });
  const stored = new Map([
    [
      oldKey,
      JSON.stringify({ document: { url, product: { name: 'Old product' } }, cachedAt: Date.now() }),
    ],
  ]);
  const artifacts = {
    get: async (key: string) => {
      const value = stored.get(key);
      return value === undefined ? null : { text: async () => value };
    },
    put: async (key: string, value: string) => stored.set(key, value),
  } as unknown as Env['ARTIFACTS'];
  const fetchPage = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(
        '<html><head><script type="application/ld+json">{"@type":"Product","name":"Current product"}</script></head><body><p>Current product</p></body></html>',
        { headers: { 'content-type': 'text/html' } },
      ),
    );
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();
  app.use('*', async (c, next) => {
    c.set('principal', { authed: true, mode: 'authenticated', teamId: 'fixture-team' });
    await next();
  });
  app.route('/v2', scrape);
  const request = (lockdown: boolean) =>
    app.request(
      '/v2/scrape',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url, formats, lockdown, maxAge: 120000 }),
      },
      { ARTIFACTS: artifacts, FIRECRAWL_V2_REVISION: '2026-12-12' },
    );

  recentScrapeJobs.set('legacy-product-cache-fixture', { url, product: { name: 'Old product' } });
  try {
    expect((await request(true)).status).toBe(404);
    expect(fetchPage).not.toHaveBeenCalled();

    const fresh = await request(false);
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toMatchObject({ data: { product: { title: 'Current product' } } });

    for (const lockdown of [false, true]) {
      const cached = await request(lockdown);
      expect(cached.status).toBe(200);
      expect(cached.headers.get('x-crawlcheap-strategy')).toBe(
        lockdown ? 'cache-lockdown' : 'cache',
      );
      expect(await cached.json()).toMatchObject({
        data: { product: { title: 'Current product' } },
      });
    }
    expect(fetchPage).toHaveBeenCalledOnce();
    expect(stored.has(oldKey)).toBe(true);
    expect(stored.size).toBe(2);
  } finally {
    recentScrapeJobs.delete('legacy-product-cache-fixture');
  }
});

it('preserves the legacy v1 product extension for pages with or without product metadata', async () => {
  const metadata =
    '<meta property="og:title" content="Legacy product"><meta property="og:description" content="Legacy description"><meta property="og:image" content="https://example.test/legacy.png">';
  for (const structured of [
    '',
    '<script type="application/ld+json">{"@type":"Product","name":"Structured product"}</script>',
  ]) {
    const response = await scrapeFixture(metadata + structured, '', ['product'], 'v1');
    expect(response.data.product).toEqual({
      name: 'Legacy product',
      description: 'Legacy description',
      url: 'https://example.test/fixture',
      image: 'https://example.test/legacy.png',
      currency: 'USD',
    });
    vi.restoreAllMocks();
  }
});

it('omits the outdated product extension on v2 job readback without rewriting the job', async () => {
  const jobId = crypto.randomUUID();
  const stored = {
    url: 'https://example.test/old',
    markdown: 'Saved text',
    product: { name: 'Old product', currency: 'USD' },
  };
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();
  app.use('*', async (c, next) => {
    c.set('principal', { authed: true, mode: 'authenticated', teamId: 'fixture-team' });
    await next();
  });
  app.route('/v2', scrape);
  recentScrapeJobs.set(jobId, stored);
  try {
    const released = await app.request(`/v2/scrape/${jobId}`, {}, {});
    expect(await released.json()).toEqual({ success: true, data: stored });
    const response = await app.request(
      `/v2/scrape/${jobId}`,
      {},
      {
        FIRECRAWL_V2_REVISION: '2026-12-12',
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: { url: stored.url, markdown: stored.markdown },
    });
    expect(recentScrapeJobs.get(jobId)).toEqual(stored);
  } finally {
    recentScrapeJobs.delete(jobId);
  }
});

it('keeps the released v2 product extension until the Worker selects the candidate', async () => {
  const result = await scrapeFixture('', '', ['product'], 'v2', {});
  expect(result).toMatchObject({
    success: true,
    data: { product: { name: 'Fixture', currency: 'USD' } },
  });
});

it('keeps variant data out of older job responses when the active contract changes', async () => {
  const id = crypto.randomUUID();
  const url = 'https://example.test/new';
  const stored = { url, product: { url, title: 'New product', variants: [] } };
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();
  app.use('*', async (c, next) => {
    c.set('principal', { authed: true, mode: 'authenticated', teamId: 'fixture-team' });
    await next();
  });
  app.route('/v2', scrape);
  app.route('/v1', v1);
  recentScrapeJobs.set(id, stored);
  try {
    const selected = { FIRECRAWL_V2_REVISION: '2026-12-12' };
    const candidate = await app.request(`/v2/scrape/${id}`, {}, selected);
    expect(await candidate.json()).toEqual({ success: true, data: stored });
    for (const [version, bindings] of [
      ['v1', selected],
      ['v2', {}],
    ] as const) {
      const response = await app.request(`/${version}/scrape/${id}`, {}, bindings);
      expect(await response.json()).toEqual({ success: true, data: { url } });
    }
    expect(recentScrapeJobs.get(id)).toEqual(stored);
  } finally {
    recentScrapeJobs.delete(id);
  }
});
