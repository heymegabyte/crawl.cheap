# Preserve full scrape, map, crawl, and status results in MCP

**Architect Role:** assigned

The MCP text formatter currently discards selected scrape fields when Markdown is present, reduces map links to URL strings, and obscures crawl pagination and status errors. Return the existing canonical data in structured MCP results alongside the established readable output. Keep crawl responses bounded to the API's current page and relay its pagination link. Advertise the engine's supported structured JSON scrape format and return failed API calls as tool errors.
