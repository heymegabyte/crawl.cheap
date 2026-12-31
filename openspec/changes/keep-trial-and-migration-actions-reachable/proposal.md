# Let a developer see both ways to try crawl.cheap on a phone

**Architect:** codex

**Architect Role:** assigned

**Owner:** Codex owns this change through verification. The project lead retains release authority.

## Why

At 320 CSS pixels a developer sees only 61 of the migration link’s 203 pixels. The trial link is fully visible, yet the decorative orb receives the center hit. At 375 pixels the same overlay intercepts the trial link and 87 pixels of the migration link are clipped. Keyboard activation reaches both sections. Both the public site and pinned source reproduced the problem.

A first-time developer can choose a sample scrape or a migration guide without dragging the page sideways. Neither action disappears when text gets larger.

## What Changes

- Keep the existing trial and migration links in the first screen’s reading order. Allow the links, heading, navigation and supporting content to reflow.
- Let the code examples and comparison table handle their own overflow. Keep controls and headings reachable by keyboard and touch.
- Use the shared theme.tools measurement and visual review to distinguish layout, hit testing and actual activation.

## Capabilities

### New Capabilities

- `first-visit-actions` covers the first visit from the homepage to the demo form and the migration examples.

## Impact

A developer can evaluate the service before making a request or committing to a migration. Keep API behavior, authentication, traffic policy, pricing, existing copy and publishing rights intact. Leave transport, compatibility and editorial work with their current owners.

[Reviewed source](https://github.com/heymegabyte/crawl.cheap/tree/787dac0ccd499aceb33a0f7ae8e7a5854a8b08cf)
