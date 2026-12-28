## ADDED Requirements

### Requirement: MCP search domain constraints

The search tool SHALL advertise supported include and exclude domain filters, categories, and scrape result enrichment. Domain comparison SHALL treat a domain and its subdomains as matches and SHALL give exclusions precedence. The same checks SHALL apply to web, news, and image result URLs.

#### Scenario: Filtered MCP search

- **WHEN** a caller filters search to a domain and excludes one of its subdomains
- **THEN** only matching non-excluded URLs are returned in both the structured result and readable content
