# Accept hosted Firecrawl context and supported crawl arguments

Expose objective and conversationId as optional client context on the six core Crawl.cheap MCP tools. Consume the context at the MCP boundary so it is neither persisted in API jobs nor rejected by strict hosted upload validation. Advertise the additional crawl scope and concurrency arguments that the API already supports. Verify a hosted upload with context on both calls and verify the expanded crawl inputs reach the real API.

Wrangler's local deployment dry run built the MCP Worker and resolved the API service binding to crawl-cheap-api in the manifest. No Worker version was uploaded. Production approval remains pending.

An authenticated local Workerd test ran the real MCP Worker against its REST Worker binding. All six core tools exposed objective in discovery. A real example.com crawl started with an objective and explicit concurrency, completed in the SQLite Durable Object, and returned structured status. The same run scraped the public page and used conversationId on a hosted PDF slot request, then uploaded a multipart PDF to local R2 and verified its extracted text. No production changes were made.

The direct MCP scrape tool also advertises the mobile, parsers, and redactPII controls that its engine supports. An end-to-end tool test confirmed that boolean redactPII replaces a fixture email with [REDACTED_EMAIL] in structured Markdown.
