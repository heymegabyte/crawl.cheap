import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { app } from '../src/index';

const candidate = process.env.CONTRACT_V2_CANDIDATE;
const sha256 = process.env.CONTRACT_V2_SHA256;

for (const { retained, injectFailure } of [
  { retained: false, injectFailure: false },
  { retained: false, injectFailure: true },
  { retained: true, injectFailure: false },
]) {
  it.skipIf(!retained && !candidate)(
    `runs the isolated API entrypoint against the contract (retained: ${retained}, fault: ${injectFailure})`,
    async () => {
      vi.resetModules();
      const scratch = mkdtempSync(join(tmpdir(), 'crawl-contract-'));
      const reportPath =
        (!retained && !injectFailure && process.env.CONTRACT_REPORT_PATH) ||
        join(scratch, 'report.json');
      const oldExitCode = process.exitCode;
      const origin = 'http://127.0.0.1:8787';
      const bindings = {
        DEMO_MODE: 'true',
        SERVICE_ORIGIN: origin,
        FIRECRAWL_V2_REVISION: '2026-12-12',
      };
      const fixture =
        '<html><head><title>Fixture</title></head><body><main><h1>Fixture</h1><a href="/guide">Guide</a><p>' +
        'Local contract fixture content. '.repeat(30) +
        '</p></main></body></html>';
      const productFixture = fixture
        .replace(
          '</head>',
          '<script type="application/ld+json">{"@type":"Product","name":"Contract product"}</script></head>',
        )
        .replace('<main>', '<header><img src="/logo.svg" alt="Fixture logo"></header><main>');
      const unexpected: string[] = [];
      vi.stubEnv('API', origin);
      vi.stubEnv('CONTRACT_V2_CANDIDATE', retained ? undefined : candidate);
      vi.stubEnv('CONTRACT_FORMAT_FIXTURE', '1');
      vi.stubEnv('CONTRACT_V2_SHA256', sha256);
      vi.stubEnv('CONTRACT_REPORT_PATH', reportPath);
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const url = new URL(req.url);
        if (
          url.origin === origin &&
          injectFailure &&
          url.pathname === '/v2/map' &&
          req.method === 'POST'
        ) {
          const requestBody = (await req.clone().json()) as { url?: string };
          if (requestBody.url) {
            const success = await app.fetch(req, bindings);
            return new Response(success.body, { status: 503, headers: success.headers });
          }
        }
        if (url.origin === origin) return app.fetch(req, bindings);
        if (['example.com', 'developer.mozilla.org'].includes(url.hostname)) {
          if (url.pathname.endsWith('.xml') || url.pathname.endsWith('robots.txt')) {
            return new Response('', { status: 404 });
          }
          return new Response(url.pathname === '/contract-product' ? productFixture : fixture, {
            headers: { 'content-type': 'text/html' },
          });
        }
        if (url.hostname === 'en.wikipedia.org' && url.pathname === '/w/api.php') {
          return Response.json([
            'fixture',
            ['Fixture search article'],
            ['Provider fixture'],
            ['https://example.com/guide'],
          ]);
        }
        unexpected.push(url.origin);
        return new Response('External provider unavailable in fixture', { status: 503 });
      });

      try {
        await import('../../../e2e/contract/run.mjs');
        const report = JSON.parse(readFileSync(reportPath, 'utf8'));
        if (!retained) expect(report.identities.v2.sha256).toBe(sha256);
        for (const probeLabel of ['scrape-product-branding', 'scrape-product-branding-readback']) {
          const formatProbe = report.conformance.find(({ label }) => label === probeLabel);
          expect(formatProbe).toMatchObject({ status: 200, conforms: !retained });
          if (retained)
            expect(formatProbe.diffs).toEqual([
              expect.stringContaining('inStock: null but not nullable'),
            ]);
        }
        expect(report.conformance.filter(({ label }) => ['scrape', 'map'].includes(label))).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ label: 'scrape', status: 200, conforms: true }),
            expect.objectContaining({
              label: 'map',
              status: injectFailure ? 503 : 200,
              conforms: !injectFailure,
            }),
          ]),
        );
        expect(report.focused).toEqual([expect.objectContaining({ status: 200, ok: true })]);
        expect(unexpected).toEqual([]);
        expect(report.statusGate.breaks).toEqual([]);
        expect(process.exitCode).toBe(injectFailure || retained ? 1 : 0);
      } finally {
        process.exitCode = oldExitCode;
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
    30_000,
  );
}
