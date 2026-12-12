import { Hono } from 'hono';
import { afterEach, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Vars } from '../src/lib/auth';
import scrape from '../src/routes/scrape';

afterEach(() => vi.restoreAllMocks());

it('returns observed branding image metadata from the scrape endpoint', async () => {
  const url = 'https://example.test/fixture';
  const fetchPage = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    expect(String(input)).toBe(url);
    return new Response(
      `<html><head><title>Fixture</title><meta property="og:site_name" content="Fixture Brand"></head>
       <body><header><a href="/brand"><img src="/logo.svg" alt="Fixture Logo"></a></header>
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
  const result = await app.request(
    '/v2/scrape',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, formats: ['branding'] }),
    },
    {},
  );
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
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
  expect(fetchPage).toHaveBeenCalledOnce();
});
