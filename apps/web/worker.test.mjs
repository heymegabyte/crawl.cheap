import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './worker.mjs';

const origin = 'https://crawl.cheap';

test('web liveness supports GET and HEAD and refuses writes', async () => {
  const get = await worker.fetch(new Request(origin + '/api/health'));
  assert.equal(get.status, 200);
  assert.match(get.headers.get('content-type'), /^application\/json/);
  assert.equal(get.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await get.json(), { ok: true, service: 'crawl-cheap-web' });
  const head = await worker.fetch(new Request(origin + '/api/health', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await worker.fetch(new Request(origin + '/api/health', { method: 'POST' }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('existing routes continue to use the asset binding', async () => {
  const request = new Request(origin + '/app/');
  const expected = new Response('assets');
  const actual = await worker.fetch(request, {
    ASSETS: {
      fetch(input) {
        assert.equal(input, request);
        return expected;
      },
    },
  });
  assert.equal(actual, expected);
});

test('the standard preview is the existing advertised PNG', () => {
  const load = (path) => readFileSync(new URL(path, import.meta.url));
  const preview = load('./public/og.png');
  assert.deepEqual(preview.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.deepEqual(preview, load('./public/assets/crawl-cheap-logo.png'));
});
