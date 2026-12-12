# December Firecrawl contract fixture run

The exact candidate v2 document `c219853b42176dc2361cfce8d969811d8678de1c6b452505bdb9bad57282cb3d`
and accepted v1 document were exercised through the repository contract runner
and the real Hono API entrypoint. Only synthetic HTML and provider responses
were used. The fixture has no live database or provider credentials and
intercepts all network activity.

The runner reports 56 of 57 v2 routes and 23 of 23 v1 routes. The new upstream
proteins route is the unimplemented v2 operation. Scrape, map, search and
credit-usage returned HTTP 200 with conforming response bodies. The attributes
fixture passed. The format probe also required observable product and branding
fields in a response conforming to the exact candidate. The same request
fails against the retained v2 schema because it rejects null variant stock.
This distinguishes an expected incompatibility from a candidate acceptance
failure. The two contract revisions need a coordinated release decision.
The coverage status gate found no 5xx or unidentified transport
failures. A separate injected HTTP 503 with a valid-looking map payload correctly
failed the response conformance gate.

Run the fixture from `apps/api` with the exact unmodified candidate file:

```sh
CONTRACT_V2_CANDIDATE=/absolute/path/to/v2-candidate.json \
CONTRACT_V2_SHA256=c219853b42176dc2361cfce8d969811d8678de1c6b452505bdb9bad57282cb3d \
../../node_modules/.bin/vitest run test/firecrawl-contract-isolated.test.ts
```

Coverage identifies whether a route answered. Conformance is proven only
for the listed fixture journeys. Acceptance of upstream compatibility
claims and the production pin still requires independent review.

The draft uses a new R2 key prefix for v2 product requests. A legacy product
record cannot satisfy a new product request. A normal request can populate
the new cache. Lockdown requires an entry for the current response shape and
returns the existing cache-miss error until one exists. The route fixture
seeds both legacy R2 and recent-memory records and verifies that lockdown
performs no fetch. It then warms R2 and verifies both cache-hit paths. Other
formats retain their existing key prefix.

Structured variants are enabled by the v2 direct scrape route. The shared
engine defaults to the existing product shape for callers that have not
opted in. The v1 direct scrape fixture verifies that page metadata, image
and currency survive with or without a structured Product node. Changes
to asynchronous document contracts require their own compatibility review.

The exact v2 candidate explicitly includes structured product data in the
saved-scrape response. The batch scrape and crawl status item schemas have
no product or branding fields, so their existing extensions retain their
previous behavior. The loopback probe now validates the saved response after
the product scrape. For historical v2 jobs whose saved product object lacks
the required title, URL or variants, readback omits the optional product
extension and leaves the saved document intact.
