## Product response candidate

The current Firecrawl candidate defines a nullable product object. A product
requires title, URL, and variants. Every variant requires an availability
object with an inStock value that can be true, false, or null.

The local candidate reads Product and ProductGroup JSON-LD before HTML
sanitization. It follows explicit variant and offer references within the
page, excludes unrelated products, and derives identifiers, condition,
images and prices from the selected records. Unknown availability stays
null. A non-product page yields null. The existing name alias remains on
recognized products. Product prices no longer assume a currency.

The extraction fixtures cover an explicit product group, reference
resolution, valid identifiers, an absent price, explicit out-of-stock and
unknown stock, and a non-product page. A route fixture verifies a full
product scraping response with no external network traffic.

Scope to retain in the compatibility review: extraction is based on
published structured metadata. HTML-only product inference, discount
calculation, legacy SDK stock coercion, and broader live conformance
remain unverified.
