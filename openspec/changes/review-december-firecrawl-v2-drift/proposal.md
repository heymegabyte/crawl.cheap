## Why

Crawl Cheap issue 5 identifies a historical Firecrawl v2 artifact whose SHA-256
differs from the pinned contract. The current source serves a third artifact.
Upstream compatibility must be reviewed against that exact candidate.

## What Changes

- Preserve the current v2 pin while reviewing the current source artifact.
- Record each changed pointer and its implementation disposition.
- Resolve the behavior-changing defaults and review response changes before a new pin.

## Impact

The review affects the Firecrawl v2 compatibility contract and its release gate.
