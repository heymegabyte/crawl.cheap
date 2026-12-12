## ADDED Requirements

### Requirement: Firecrawl v2 pin promotion is tied to exact candidate evidence

A candidate SHALL be reviewed against the last accepted pin before promotion.

#### Scenario: The upstream bytes change after a drift issue is created

- **WHEN** the current upstream artifact has a different digest than the issue attachment
- **THEN** the review identifies and classifies the current artifact separately
- **AND** production retains the reviewed pin until the new candidate passes acceptance
