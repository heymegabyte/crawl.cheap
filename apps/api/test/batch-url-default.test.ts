import { Hono } from 'hono';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Vars } from '../src/lib/auth';
import batch from '../src/routes/batch';
import v1 from '../src/routes/v1';

const { register, startBatch, checkThreatPolicy } = vi.hoisted(() => ({
  register: vi.fn(async () => undefined),
  startBatch: vi.fn(async ({ urls }: { urls: string[] }) => ({
    invalidURLs: urls.filter((url) => url === 'not-a-url'),
  })),
  checkThreatPolicy: vi.fn(async () => undefined),
}));

vi.mock('../src/crawl-do', async (load) => ({
  ...(await load<typeof import('../src/crawl-do')>()),
  registerActiveCrawl: register,
}));
vi.mock('../src/lib/local-jobs', () => ({
  getCrawlRunner: () => ({ startBatch }),
}));
vi.mock('../src/lib/durable-state', async (load) => ({
  ...(await load<typeof import('../src/lib/durable-state')>()),
  assertThreatPolicyAllowed: checkThreatPolicy,
}));

const app = new Hono<{ Bindings: Env; Variables: Vars }>();
app.use('*', async (c, next) => {
  c.set('principal', { authed: true, mode: 'authenticated', teamId: 'fixture-team' });
  await next();
});
app.route('/v2', batch);
app.route('/v1', v1);

function submit(
  version: 'v1' | 'v2',
  ignoreInvalidURLs?: boolean,
  urls = ['https://example.test/', 'not-a-url'],
  bindings: Env = { FIRECRAWL_V2_REVISION: '2026-12-12' },
) {
  return app.request(
    `/${version}/batch/scrape`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ urls, ignoreInvalidURLs }),
    },
    bindings,
  );
}

beforeEach(() => vi.clearAllMocks());

it.each([undefined, false])(
  'rejects malformed v2 input before starting a job when ignoreInvalidURLs is %s',
  async (flag) => {
    const response = await submit('v2', flag);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, code: 'BAD_REQUEST' });
    expect(checkThreatPolicy).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    expect(startBatch).not.toHaveBeenCalled();
  },
);

it('retains the explicit v2 skip option and reports omitted URLs', async () => {
  const response = await submit('v2', true);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ success: true, invalidURLs: ['not-a-url'] });
  expect(startBatch).toHaveBeenCalledOnce();
});

it('preserves the current v1 omission behavior', async () => {
  const response = await submit('v1');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ success: true, invalidURLs: ['not-a-url'] });
  expect(startBatch).toHaveBeenCalledWith(
    expect.objectContaining({ ignoreInvalidURLs: true }),
    expect.any(String),
    expect.any(Object),
  );
});

it('accepts a valid v2 batch with the flag omitted', async () => {
  const response = await submit('v2', undefined, ['https://example.test/']);
  expect(response.status).toBe(200);
  expect(await response.json()).not.toHaveProperty('invalidURLs');
  expect(startBatch).toHaveBeenCalledOnce();
});

it('honors the released batch default when no candidate is selected', async () => {
  const response = await submit('v2', undefined, undefined, {});
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ success: true, invalidURLs: ['not-a-url'] });
  expect(startBatch).toHaveBeenCalledOnce();
});
