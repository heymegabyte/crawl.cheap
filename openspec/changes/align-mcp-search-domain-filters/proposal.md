# Align MCP search domain filters with the Firecrawl search contract

**Architect Role:** assigned

The hosted Crawl.cheap search tool omits domain filters, categories, and result-enrichment options already represented in its REST contract. Exclusions are accepted by REST but not forwarded. Surface supported options in MCP, enforce included and excluded domains on returned results, and provide machine-readable results alongside the existing text rendering. Keep the native search and keyless behavior for callers that do not request filters.
