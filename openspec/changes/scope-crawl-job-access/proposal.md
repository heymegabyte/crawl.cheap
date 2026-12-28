# Scope access to crawl jobs

The Browse.tools connector will use a dedicated Crawl.cheap team. Crawl and batch job IDs currently reach shared runners without checking the owner already stored in job metadata. Require the requesting team to match that owner across v1 and v2 status, watch, errors, cancel, and active listings. Return 404 for individual jobs outside the caller's team. Keep the existing shared demo identity for anonymous demo requests. Verify that a second team cannot access another team's jobs and that the original team can still read them.

Local Workerd verification used Wrangler with the real SQLite-backed CrawlCoordinator binding and two locally minted keys. The owner could read a public example.com crawl through both API versions. The second team received 404 from status, errors, and cancellation on both versions. This confirms Durable Object RPC and its owner metadata in addition to the in-process API suite. The Worker was never deployed.
