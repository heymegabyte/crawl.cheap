import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { unstable_readConfig } from 'wrangler';

const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));

function rootKeys(text: string) {
  const statement = ts.parseJsonText('wrangler.jsonc', text).statements[0];
  if (!statement || !ts.isObjectLiteralExpression(statement.expression)) {
    throw new Error('Expected an API configuration object');
  }
  return statement.expression.properties.flatMap((entry) =>
    entry.name && ts.isStringLiteral(entry.name) ? [entry.name.text] : [],
  );
}

describe('production API hosts', () => {
  it('distinguishes top-level switches from comments and nested settings', () => {
    const keys = rootKeys(`{
      // "workers_dev": false,
      "workers_dev": false,
      "env": { "test": { "workers_dev": true } },
      "workers_dev": true
    }`);
    expect(keys).toEqual(['workers_dev', 'env', 'workers_dev']);
  });

  it('declares each routing choice exactly once', () => {
    const keys = rootKeys(readFileSync(config, 'utf8'));
    for (const field of ['workers_dev', 'preview_urls', 'routes']) {
      expect(keys.filter((key) => key === field)).toHaveLength(1);
    }
  });

  it('keeps both documented hosts and disables version preview URLs', () => {
    const api = unstable_readConfig({ config });
    expect(api.name).toBe('crawl-cheap-api');
    expect(api.workers_dev).toBe(true);
    expect(api.preview_urls).toBe(false);
    expect(api.routes).toEqual([{ pattern: 'api.crawl.cheap', custom_domain: true }]);
  });
});
