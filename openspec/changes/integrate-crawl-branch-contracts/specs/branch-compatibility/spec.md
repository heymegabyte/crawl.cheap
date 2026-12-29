## ADDED Requirements

### Requirement: Preserve theme and discovery integration

The public homepage and console SHALL load the shared cyan stylesheet once, and the generated short index SHALL link to the full machine-readable corpus.

#### Scenario: Refresh the public files

- **WHEN** the site is built using its installed theme and SEO packages
- **THEN** both pages retain the shared theme and the short discovery index links to the generated full corpus

### Requirement: Keep the released and candidate contracts separate

The API SHALL preserve the existing v1 and pinned v2 defaults until a Worker explicitly selects the reviewed December revision.

#### Scenario: Submit mixed valid and invalid URLs

- **WHEN** a v2 batch omits its invalid URL policy
- **THEN** the released API reports the invalid URLs and the selected candidate rejects them before creating a job

#### Scenario: Retrieve a saved product

- **WHEN** an API caller reads a historical product or reuses a cached scrape
- **THEN** the current contract retains its historical response and candidate callers receive only compatible product fields without rewriting stored documents
