# December Firecrawl contract fixture run

## Integration on main

The prior rehearsal below describes the review branch. Main keeps the released
batch default, product shape and upstream pin. The isolated fixture supplies
`FIRECRAWL_V2_REVISION=2026-12-12` directly as a Worker binding. A request
cannot select the revision. The retained-schema comparison runs even without
the candidate file. Both candidate cases require the unchanged file and digest
below. Production promotion still requires the coordinated release decision.

## Review branch evidence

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

## Coordinated release rehearsal

The Worker bundle at `a46521d` compiled with Wrangler dry run. The uploaded
artifact estimate was 1,076.83 KiB compressed. In a separate archived copy, the
proposed pin matched the candidate digest and the saved November pin matched
the original manifest digest. The explicit delta guard accepted the exact
candidate compared with itself. That integrity check leaves approval of the
November-to-December transition open.

For release acceptance, bind the accepted transition to the exact two file
digests and the classified delta fingerprint. Record the current Worker
deployment and the corresponding Git revision before promotion. The same
release revision must contain the runtime change, pin, manifest and approved
disposition. Retain the November file bytes and prior Worker version for
rollback. Keep unsupported surfaces visible in the compatibility matrix.

Verify the deployed Worker revision, health, v1 product output, v2 fresh and
saved product and branding, and warmed product cache and lockdown with
dedicated test fixtures. Use the December schema to check response bodies.
If acceptance fails, restore the prior Worker version and revert the paired
pin and runtime revision. Verify the prior deployment, contract identity and
health again before resuming rollouts. No rollback or production write was
performed in the rehearsal.
