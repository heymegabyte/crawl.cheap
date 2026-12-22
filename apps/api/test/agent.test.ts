import { describe, it, expect } from 'vitest';
import agentRoute from '../src/routes/agent';
import { makeApp, postJson, postRaw, demoEnv, authedEnv, authHeader } from './_harness';
import type { Env } from '../src/env';

const app = makeApp(agentRoute);

// Real UUIDs for :id routes (the route calls assertUuidOrFail). Distinct per test so the
// in-memory agent-job store (populated by POST) never leaks into a GET expectation.
const UUID_A = '21111111-2222-4333-8444-555555555501';
const UUID_B = '21111111-2222-4333-8444-555555555502';
const UUID_C = '21111111-2222-4333-8444-555555555503';

/**
 * Fake EXTRACT Durable Object namespace. `getExtractRunner` delegates to this stub's
 * `start`/`status` when `env.EXTRACT` is present — no real DO or network runs.
 */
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
      agentEnv({ start: async () => {}, status: async () => ({ status: 'completed' }) }),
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
          status: async () => ({ status: 'completed', data: { ok: true } }),
        },
        demoEnv(),
      ),
    );
    expect(res.status).toBe(200);
    expect(started).toBe(true);
  });
});

describe('POST /v2/agent — validation', () => {
  it('400s a missing prompt', async () => {
    let started = false;
    const res = await app.request(
      '/v2/agent',
      postJson({}, authHeader),
      agentEnv({
        start: async () => {
          started = true;
        },
        status: async () => ({ status: 'completed' }),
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
      agentEnv({ start: async () => {}, status: async () => ({ status: 'completed' }) }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s a wrong-typed prompt (number, not string)', async () => {
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 42 }, authHeader),
      agentEnv({ start: async () => {}, status: async () => ({ status: 'completed' }) }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s too many urls (max 10)', async () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`);
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'research', urls }, authHeader),
      agentEnv({ start: async () => {}, status: async () => ({ status: 'completed' }) }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('400s malformed (non-JSON) body', async () => {
    const res = await app.request(
      '/v2/agent',
      postRaw('}{', authHeader),
      agentEnv({ start: async () => {}, status: async () => ({ status: 'completed' }) }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST_INVALID_JSON');
  });
});

describe('POST /v2/agent — success', () => {
  it('starts the extract runner with web-search enabled and returns a job id', async () => {
    let startArgs: Record<string, unknown> | undefined;
    const res = await app.request(
      '/v2/agent',
      postJson({ prompt: 'who founded the company', urls: ['https://example.com'] }, authHeader),
      agentEnv({
        start: async (args: Record<string, unknown>) => {
          startArgs = args;
        },
        status: async () => ({ status: 'completed', data: { founder: 'Ada' } }),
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
    expect(typeof startArgs?.prompt).toBe('string');
    expect(startArgs?.urls).toEqual(['https://example.com']);
  });
});

describe('GET /v2/agent/:id — status', () => {
  it('401s an unauthenticated GET when demo mode is off', async () => {
    const res = await app.request(
      `/v2/agent/${UUID_A}`,
      undefined,
      agentEnv({ status: async () => null }),
    );
    expect(res.status).toBe(401);
  });

  it('400s a non-UUID job id', async () => {
    const res = await app.request(
      '/v2/agent/not-a-uuid',
      { headers: authHeader },
      agentEnv({ status: async () => null }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BAD_REQUEST');
  });

  it('404s when neither a record nor a live runner status exists', async () => {
    const res = await app.request(
      `/v2/agent/${UUID_A}`,
      { headers: authHeader },
      agentEnv({ status: async () => null }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).success).toBe(false);
  });

  it('returns success:true with data for a completed job', async () => {
    const res = await app.request(
      `/v2/agent/${UUID_B}`,
      { headers: authHeader },
      agentEnv({
        status: async () => ({
          status: 'completed',
          data: { founder: 'Ada Lovelace' },
          sources: { 'https://example.com': { url: 'https://example.com' } },
        }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('completed');
    expect(body.data.founder).toBe('Ada Lovelace');
  });

  it('returns success:false for a failed job', async () => {
    const res = await app.request(
      `/v2/agent/${UUID_C}`,
      { headers: authHeader },
      agentEnv({ status: async () => ({ status: 'failed', error: 'no sources found' }) }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.status).toBe('failed');
  });
});
