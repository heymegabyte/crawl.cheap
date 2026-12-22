import { describe, it, expect } from 'vitest';
import agentRoute from '../src/routes/agent';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';
import type { Env } from '../src/env';

const app = makeApp(agentRoute);

/** Fake EXTRACT Durable Object namespace (the agent route reuses the extract DO). */
function fakeExtractNamespace(stub: Record<string, unknown>): Env['EXTRACT'] {
  return {
    idFromName: (name: string) => ({ name }),
    get: () => stub,
  } as unknown as Env['EXTRACT'];
}

function agentEnv(stub: Record<string, unknown>, base: Env = authedEnv()): Env {
  return { ...base, EXTRACT: fakeExtractNamespace(stub) };
}

describe('POST /v2/agent — auth gate', () => {
  it('401s unauthenticated caller when demo mode is off', async () => {
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'find pricing' }),
      agentEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });

  it('allows a keyless caller in demo mode', async () => {
    let started = false;
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'find pricing' }),
      agentEnv(
        {
          start: async () => {
            started = true;
          },
        },
        demoEnv(),
      ),
    );
    expect(res.status).toBe(200);
    expect(started).toBe(true);
  });
});

describe('POST /v2/agent — binding + validation', () => {
  it('501s when the EXTRACT DO binding is absent', async () => {
    const res = await app.request('/v2/agent', postJson({ prompt: 'hi' }, authHeader), authedEnv());
    expect(res.status).toBe(501);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/EXTRACT Durable Object binding/i);
  });

  it('400s a missing prompt', async () => {
    let started = false;
    const res = await app.request(
      '/v2/agent',
      postJson({}, authHeader),
      agentEnv({
        start: async () => {
          started = true;
        },
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST');
    expect(started).toBe(false);
  });

  it('400s an empty-string prompt (min length 1)', async () => {
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: '' }, authHeader),
      agentEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s a wrong-typed prompt (number, not string)', async () => {
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 42 }, authHeader),
      agentEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s too many urls (max 10)', async () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`);
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'research', urls }, authHeader),
      agentEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s malformed (non-JSON) body', async () => {
    const res = await app.request(
      '/v2/agent',
      postRaw('}{', authHeader),
      agentEnv({ start: async () => {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST_INVALID_JSON');
  });
});

describe('POST /v2/agent — success', () => {
  it('starts the extract DO with web-search enabled and returns a job id', async () => {
    let startArgs: Record<string, unknown> | undefined;
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'who founded the company', urls: ['https://example.com'] }, authHeader),
      agentEnv({
        start: async (args: Record<string, unknown>) => {
          startArgs = args;
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(typeof body.id).toBe('string');
    expect(body.id.length).toBeGreaterThan(0);
    // Verifies the route wires web search + sources on for the agent.
    expect(startArgs?.enableWebSearch).toBe(true);
    expect(startArgs?.showSources).toBe(true);
    expect(startArgs?.prompt).toBe('who founded the company');
    expect(startArgs?.urls).toEqual(['https://example.com']);
  });
});

describe('GET /v2/agent/:id — status', () => {
  it('404s when the DO has no such job', async () => {
    const res = await app.request('/v2/agent/none', undefined, agentEnv({ status: async () => null }));
    expect(res.status).toBe(404);
    expect((await res.json()).success).toBe(false);
  });

  it('returns success:true with data for a completed job', async () => {
    const res = await app.request(
      '/v2/agent/job-1',
      undefined,
      agentEnv({
        status: async () => ({
          status: 'completed',
          data: { founder: 'Ada Lovelace' },
          sources: ['https://example.com'],
        }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('completed');
    expect(body.data.founder).toBe('Ada Lovelace');
    expect(body.sources).toEqual(['https://example.com']);
  });

  it('returns success:false with error for a failed job', async () => {
    const res = await app.request(
      '/v2/agent/job-2',
      undefined,
      agentEnv({
        status: async () => ({ status: 'failed', error: 'no sources found' }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.status).toBe('failed');
    expect(body.error).toBe('no sources found');
  });

  it('501s status when the EXTRACT binding is absent', async () => {
    const res = await app.request('/v2/agent/anything', undefined, authedEnv());
    expect(res.status).toBe(501);
  });
});
