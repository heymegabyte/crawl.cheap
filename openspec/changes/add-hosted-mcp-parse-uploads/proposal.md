# Support two-call document uploads in the hosted MCP

**Architect Role:** assigned

Hosted Firecrawl supports an upload initiation call and a second parse call with the upload reference. Crawl.cheap has a verified REST upload and parse pipeline, but its MCP exposes only URL and inline modes. Add an authenticated MCP adapter around the existing pipeline. Retain direct URL and inline modes. Scope parse completion to the upload owner and expiry. Keep bytes and credentials out of the MCP tool arguments and response.

A local two-Worker Workerd test allocated a slot, uploaded multipart PDF bytes, stopped both Worker processes, and restarted them using the same local D1 and R2 persistence directory. The original authorized MCP caller recovered the expected PDF text via uploadRef after the restart. This confirms that the second leg can resolve persisted upload ownership and content without the in-memory slot map. No production resources were written.
