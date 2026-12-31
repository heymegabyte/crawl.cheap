## ADDED Requirements

### Requirement: First-visit actions stay visible and reachable
The homepage SHALL allow a developer to choose either the sample form or the migration guide with a keyboard or pointer, without horizontal page scrolling or decoration intercepting a control.

#### Scenario: Choose a sample
- **WHEN** the developer activates the trial action from a narrow homepage
- **THEN** the demo heading and URL input are reachable and no scrape is submitted by navigation

#### Scenario: Inspect migration
- **WHEN** the developer follows the migration action and changes languages
- **THEN** the correct instructions are visible and the page keeps a readable width

#### Scenario: Use a narrower screen or larger text
- **WHEN** the browser has 320 CSS pixels or text is enlarged
- **THEN** the two action labels remain readable and code and comparisons may scroll locally without forcing a wider page

#### Scenario: Navigate with reduced motion
- **WHEN** a keyboard user requests reduced motion and moves between the header and the first actions
- **THEN** a visible focus indicator identifies each intended destination without the sticky header obscuring it

#### Scenario: A developer opens the guide menu
- **WHEN** the developer expands the guide menu on a phone or tablet
- **THEN** the panel uses the navigation row as its width boundary, the guides can be read and reached, and the developer can dismiss the menu and continue

#### Scenario: Find and read an example without a pointer
- **WHEN** a developer jumps to the main content and uses the keyboard to read a wide migration example
- **THEN** one main landmark contains both actions and the example can receive focus and scroll without shifting the page

#### Scenario: Read the action in context
- **WHEN** a developer reads the first visit and its examples on a phone or desktop
- **THEN** decorative layers stay behind the text, normal text meets at least 4.5 to 1 contrast, large text meets 3 to 1, and the reading link in a paragraph has a non-color cue
