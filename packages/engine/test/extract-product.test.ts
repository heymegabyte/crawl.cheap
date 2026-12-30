import { describe, expect, it } from 'vitest';
import { extractProduct } from '../src/extract-product';

const origin = 'https://example.test/fixture';

describe('Firecrawl product metadata', () => {
  it('maps referenced variants and offers while preserving unknown availability', () => {
    const result = extractProduct(
      [
        {
          '@graph': [
            {
              '@type': 'ProductGroup',
              name: 'Fixture',
              url: '/products/fixture',
              hasVariant: [{ '@id': '#blue' }, { '@id': '#red' }],
            },
            {
              '@type': 'Product',
              '@id': '#blue',
              name: 'Fixture Blue',
              sku: 'BLUE',
              gtin13: '0123456789012',
              mpn: 'part-blue',
              image: '/blue.png',
              offers: {
                '@type': 'Offer',
                price: '12.50',
                priceCurrency: 'EUR',
                availability: 'https://schema.org/InStock',
                itemCondition: 'https://schema.org/NewCondition',
              },
            },
            { '@type': 'Product', '@id': '#red', name: 'Fixture Red', sku: 'RED' },
            { '@type': 'Product', name: 'Unrelated product' },
          ],
        },
      ],
      origin,
    );
    expect(result).toMatchObject({
      title: 'Fixture',
      url: 'https://example.test/products/fixture',
      variants: [
        {
          title: 'Fixture Blue',
          sku: 'BLUE',
          gtin: '0123456789012',
          mpn: 'part-blue',
          condition: 'new',
          price: { amount: 12.5, currency: 'EUR' },
          availability: { inStock: true },
          images: [{ url: 'https://example.test/blue.png' }],
        },
        { title: 'Fixture Red', sku: 'RED', availability: { inStock: null } },
      ],
    });
    expect(result?.variants[1]).not.toHaveProperty('price');
    expect(result?.variants[1]).not.toHaveProperty('condition');
  });

  it('reports explicit out-of-stock signals and ignores non-product documents', () => {
    expect(
      extractProduct(
        [
          {
            '@type': 'Product',
            name: 'Fixture',
            offers: { '@type': 'Offer', availability: 'OutOfStock', price: 'undisclosed' },
          },
        ],
        origin,
      )?.variants,
    ).toEqual([{ title: 'Fixture', availability: { inStock: false } }]);
    expect(extractProduct([{ '@type': 'WebPage', name: 'Fixture' }], origin)).toBeNull();
  });
});
