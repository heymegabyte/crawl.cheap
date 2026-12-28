**Architect:** Codex

**Architect Role:** assigned

Codex owns apps/api/wrangler.jsonc, one API configuration test and this record. Budget 12 minutes from 655c1c5. The November change 467ff8a retained workers.dev. The README and SECURITY.md document both public domains. Wrangler 4.148.0 resolves workers_dev to true and preview_urls to false. The API and authentication health probes matched on both hosts. Remove the stale disabled declaration and its comment.

Use the project's locked Wrangler and a Vitest test. Compare effective route metadata, bundled JavaScript and the source map before and after, then verify the existing public routes and version again. This is a source correction with no production behavior change. Avoid rolling the unrelated API candidate over the serving release. Keep existing TLS, editorial and API compatibility work with its owners. Roll back by reverting this change.

## Evidence on 21 December 2026

The old file failed the TypeScript syntax-tree check on the two workers_dev fields. Wrangler 4.148.0 reported the same API name, enabled workers.dev, disabled previews and custom domain in both versions. API type checking, a separate regression test type check, Prettier on the new test and 31 API tests passed locally.

Dry runs in the same output directory produced identical JavaScript (SHA-256 4fd47704684f89200ddaded10b187ae81dbbf433b011d57f3aec24f733e235aa) and source map (0262e07fd48be071e383798169d9a5be84c01cb6045545f55fa6241d8726c2e4). Different output directories change sourceRoot.

Before publication both /health and /api/auth/health returned the expected objects on api.crawl.cheap and crawl-cheap-api.manhattan.workers.dev. The serving version f3fde924-70d1-42f2-b46b-8da703ad1583 predates current main. This source cleanup preserves both endpoints. The health probes cannot qualify the provider flow, pending TLS review or a new deployment.
