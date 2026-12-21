## ADDED Requirements

### Requirement: Unambiguous production API routing

The Crawl Cheap API configuration SHALL declare its hosting choices once and retain both documented production hosts with preview URLs disabled.

#### Scenario: Validate the production route
- **WHEN** the API configuration is read with the project's Wrangler
- **THEN** workers.dev remains enabled and the sole custom domain is api.crawl.cheap
- **AND** version preview URLs remain disabled

#### Scenario: Conflicting declarations
- **WHEN** a second workers_dev declaration shadows the first
- **THEN** the local configuration check fails regardless of the effective value
