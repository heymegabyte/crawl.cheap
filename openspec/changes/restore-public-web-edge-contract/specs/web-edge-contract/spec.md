## ADDED Requirements

### Requirement: Serve the public marketing Worker contract

The marketing Worker SHALL expose a no-store JSON liveness response and
serve the existing branded preview at the standard `/og.png` URL.

#### Scenario: Monitoring the public marketing hostname

- **WHEN** a request uses GET or HEAD on the standard liveness and image paths
- **THEN** the routes respond successfully with their expected media types
