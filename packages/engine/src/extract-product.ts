type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value == null ? [] : [value];
}

function schemaTerm(value: unknown): string | undefined {
  return text(value)?.split(/[\/#]/).at(-1);
}

function isType(node: JsonObject, type: string): boolean {
  return list(node['@type']).some((value) => schemaTerm(value) === type);
}

function webUrl(value: unknown, base: string): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  try {
    const url = new URL(raw, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const conditions = new Map([
  ['NewCondition', 'new'],
  ['UsedCondition', 'used'],
  ['RefurbishedCondition', 'refurbished'],
  ['DamagedCondition', 'damaged'],
]);

export function extractProduct(documents: JsonObject[], pageUrl: string) {
  const nodes = documents.flatMap((node) => [
    node,
    ...list(node['@graph'])
      .map(object)
      .filter((entry) => entry !== undefined),
  ]);
  const byId = new Map(
    nodes.flatMap((node) => {
      const id = text(node['@id']);
      return id ? [[id, node] as const] : [];
    }),
  );
  const resolve = (value: unknown) => {
    const node = object(value);
    const id = text(node?.['@id']);
    return id && node ? { ...byId.get(id), ...node } : node;
  };
  const product =
    nodes.find((node) => isType(node, 'ProductGroup') && text(node.name)) ??
    nodes.find((node) => isType(node, 'Product') && text(node.name));
  const title = text(product?.name);
  if (!product || !title) return null;

  const candidates = isType(product, 'ProductGroup')
    ? list(product.hasVariant).flatMap((value) => {
        const variant = resolve(value);
        return variant && isType(variant, 'Product') ? [variant] : [];
      })
    : [product];
  const variants = candidates.flatMap((variant) => {
    const offers = list(variant.offers).flatMap((value) => {
      const offer = resolve(value);
      if (offer && isType(offer, 'Offer')) return [offer];
      return list(offer?.offers).flatMap((entry) => {
        const nested = resolve(entry);
        return nested && isType(nested, 'Offer') ? [nested] : [];
      });
    });
    return (offers.length ? offers : [undefined]).map((offer) => {
      const stock = schemaTerm(offer?.availability);
      const inStock =
        stock === 'InStock' || stock === 'LimitedAvailability'
          ? true
          : stock === 'OutOfStock' || stock === 'SoldOut' || stock === 'Discontinued'
            ? false
            : null;
      const condition = conditions.get(
        schemaTerm(offer?.itemCondition ?? variant.itemCondition) ?? '',
      );
      const gtin = [offer, variant]
        .flatMap((source) =>
          ['gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14'].map((key) => text(source?.[key])),
        )
        .find((value) => value !== undefined && /^(?:\d{8}|\d{12,14})$/u.test(value));
      const rawPrice = offer?.price;
      const amount =
        typeof rawPrice === 'number'
          ? rawPrice
          : typeof rawPrice === 'string' && /^\d+(?:\.\d+)?$/u.test(rawPrice.trim())
            ? Number(rawPrice)
            : NaN;
      const rawImages = offer?.image ?? variant.image;
      const images = list(rawImages).flatMap((entry) => {
        const image = object(entry);
        const url = webUrl(image?.contentUrl ?? image?.url ?? entry, pageUrl);
        const alt = text(image?.caption);
        return url ? [{ url, ...(alt ? { alt } : {}) }] : [];
      });
      const sku = text(offer?.sku) ?? text(variant.sku);
      const mpn = text(offer?.mpn) ?? text(variant.mpn);
      const currency = text(offer?.priceCurrency);
      const variantTitle = text(variant.name);
      return {
        ...(sku ? { sku } : {}),
        ...(gtin ? { gtin } : {}),
        ...(mpn ? { mpn } : {}),
        ...(condition ? { condition } : {}),
        ...(variantTitle ? { title: variantTitle } : {}),
        ...(Number.isFinite(amount) && amount >= 0
          ? { price: { amount, ...(currency ? { currency } : {}) } }
          : {}),
        availability: { inStock },
        ...(images.length ? { images } : {}),
      };
    });
  });
  const brand = text(product.brand) ?? text(resolve(product.brand)?.name);
  const category = text(product.category);
  const description = text(product.description);
  return {
    title,
    name: title,
    url: webUrl(product.url, pageUrl) ?? pageUrl,
    variants,
    ...(brand ? { brand } : {}),
    ...(category ? { category } : {}),
    ...(description ? { description } : {}),
  };
}
