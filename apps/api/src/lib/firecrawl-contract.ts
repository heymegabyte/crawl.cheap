import type { Document } from '@crawlcheap/contracts';
import type { Env } from '../env';

/** The candidate changes both batch admission and product responses. Only a Worker can opt in. */
export function usesDecemberV2(env: Env): boolean {
  return env.FIRECRAWL_V2_REVISION === '2026-12-12';
}

/** Keep a saved document intact when a different revision reads its optional product field. */
export function documentForRevision(doc: Document, variants: boolean): Document {
  const { product, ...rest } = doc;
  if (product === undefined) return doc;
  const hasVariants =
    product === null ||
    (typeof product === 'object' &&
      'title' in product &&
      typeof product.title === 'string' &&
      'url' in product &&
      typeof product.url === 'string' &&
      'variants' in product &&
      Array.isArray(product.variants));
  return variants === hasVariants ? doc : rest;
}
