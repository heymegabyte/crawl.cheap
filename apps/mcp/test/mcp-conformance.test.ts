import { describe, it, expect } from 'vitest';
import { app } from '../src/index';
import type { Env as McpEnv } from '../src/env';

/**
 * MCP conformance suite — the production MCP Worker (`apps/mcp`) answers
 * JSON-RPC 2.0 at /mcp: initialize · tools/list · an allowed tools/call ·
 * unknown-method error · unknown-tool error · and the GET
 * /.well-known/mcp.json server card.
 *
 * The apex forwarder that exposes this at https://crawl.cheap/mcp lives in
 * apps/web/worker.mjs and is covered by apps/web/worker.test.mjs.
 */

const MCP_ENV = {} as McpEnv; // firecrawl_find_tools is pure/in-memory — no bindings needed.

async function rpc(method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  }, MCP_ENV);
  return { res, json: (await res.json()) as Record<string, unknown> };
}

describe('crawl.cheap MCP — /mcp JSON-RPC 2.0 conformance', () => {
  it('initialize returns protocolVersion + serverInfo + capabilities', async () => {
    const { res, json } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '1' },
    });
    expect(res.status).toBe(200);
    expect(json.jsonrpc).toBe('2.0');
    const result = json.result as Record<string, unknown>;
    expect(result.protocolVersion).toBe('2025-06-18');
    expect((result.serverInfo as Record<string, unknown>).name).toBe('crawl.cheap');
    expect(result.capabilities).toHaveProperty('tools');
  });

  it('tools/list returns the firecrawl_* tool catalog with input schemas', async () => {
    const { res, json } = await rpc('tools/list', {}, 2);
    expect(res.status).toBe(200);
    const tools = (json.result as { tools: Array<Record<string, unknown>> }).tools;
    expect(Array.isArray(tools)).toBe(true);
    expect(tools.length).toBeGreaterThan(0);
    const names = tools.map((t) => t.name);
    expect(names).toContain('firecrawl_scrape');
    expect(names).toContain('firecrawl_search');
    for (const t of tools) {
      expect(typeof t.name).toBe('string');
      expect(t).toHaveProperty('inputSchema');
    }
  });

  it('tools/call runs an allowed read-only tool and returns content', async () => {
    const { res, json } = await rpc(
      'tools/call',
      { name: 'firecrawl_find_tools', arguments: { query: 'scrape a url to markdown', k: 3 } },
      3,
    );
    expect(res.status).toBe(200);
    const result = json.result as { content: Array<{ type: string; text: string }>; isError: boolean };
    expect(result.isError).toBe(false);
    expect(Array.isArray(result.content)).toBe(true);
    expect(result.content[0]?.type).toBe('text');
    expect(result.content[0]?.text.length).toBeGreaterThan(0);
  });

  it('unknown method returns a JSON-RPC -32601 error', async () => {
    const { res, json } = await rpc('does/not/exist', {}, 4);
    expect(res.status).toBe(200);
    expect(json.result).toBeUndefined();
    const error = json.error as { code: number; message: string };
    expect(error.code).toBe(-32601);
    expect(error.message).toMatch(/not found/i);
  });

  it('tools/call on an unknown tool returns -32602', async () => {
    const { json } = await rpc('tools/call', { name: 'no_such_tool', arguments: {} }, 5);
    const error = json.error as { code: number };
    expect(error.code).toBe(-32602);
  });

  it('GET /.well-known/mcp.json serves the server card', async () => {
    const res = await app.request('/.well-known/mcp.json', {}, MCP_ENV);
    expect(res.status).toBe(200);
    const card = (await res.json()) as Record<string, unknown>;
    expect(card.$schema).toContain('modelcontextprotocol.io');
    expect((card.serverInfo as Record<string, unknown>).name).toBe('crawl.cheap');
    expect(Array.isArray(card.endpoints)).toBe(true);
  });
});
