## ADDED Requirements

### Requirement: Structured crawling results

The scrape, map, crawl, and crawl-status MCP tools SHALL preserve the requested data and paging metadata in structured results, while retaining existing readable content. An invalid or inaccessible crawl SHALL return a tool error.

#### Scenario: Multi-format scrape

- **WHEN** a caller requests Markdown and links for the same page
- **THEN** both outputs are present in one structured result
