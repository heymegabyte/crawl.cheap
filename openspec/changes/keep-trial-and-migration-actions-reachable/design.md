# Design

**Architect:** codex

**Architect Role:** assigned

**Owner:** Codex owns this change through verification. The project lead retains release authority.

## Context

The shell lives in `apps/web/public/index.html`. Its hero uses the shared button styles, two intrinsic grid tracks, an absolutely positioned orb and a clipped header. A 320-pixel page has 538 pixels of content. The nested menu, long code and table need their own checks. The Worker also fronts MCP and OAuth routes. A generated site refresh can rewrite unrelated editorial assets.

## Goals / Non-Goals

Fix this page’s arrangement using its existing controls, labels and styling. Keep generalized measurement and reusable browser logic in the shared theme.tools testing package. Keep the main API, blog, Studio and deployment infrastructure unchanged.

## Decisions

- Use flexible tracks and deliberate wrapping for the product layout. Keep examples intact in their own reading regions. The [W3C reflow guidance](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) describes why a wide comparison table needs a local boundary.
- Allow the existing glow to remain decorative with [pointer event routing](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/pointer-events). Confirm descendants of a link are still usable.
- Use the existing `tt-comparison__scroll` style for the comparison region. Check the shared navigation and the sticky header at the actual content widths.
- Keep initial layout, geometric intersection, receiver at the center, keyboard navigation, pointer activation and destination visibility as independent checks. Compare source and deployed revisions separately.

## Risks / Trade-offs

A screenshot may hide a dead center and an automated click may scroll a link into view. Hidden root overflow can conceal a clipped ancestor. The normal predeploy generator rebuilds the publishing corpus. Require a scoped asset comparison and retain the active Worker version before routing any traffic.

## Verification and recovery

Start at `/` in Chromium, Firefox and WebKit. Check 320, 375, 768, 1024, 1280, 1440, 1536 and 1920 CSS pixels. Include enlarged text, reduced motion, menu open and keyboard focus. Record before and after controls, heading visibility and screenshots. Use the URL input and SDK tabs as endpoints. Submit no API calls. Run Worker route tests, compare the deployment with the exact tested tree and revert only this change on regression. Never weaken TLS or replace unrelated assets.

## Navigation evidence

In the deployed composition a 44-pixel nested navigation element constrains the shared menu. Its open guide area measures 26 pixels on a 320-pixel page. The page also applies its sticky backdrop to the nested navigation. Keep the shared trigger and interaction script. Anchor the panel to the containing navigation row and limit the sticky treatment to the outer navigation. Test both sides of the existing 720-pixel breakpoint.

## Keyboard access to examples

At 320 pixels the new reflow keeps five examples inside local scroll areas that axe flags for keyboard access, including the active Python example. Provide keyboard focus and a short accessible name for each sample. Keep one [main landmark](https://www.w3.org/WAI/ARIA/apg/patterns/landmarks/examples/main/) outside the navigation and footer. Preserve the existing accessible names on the home links and avoid repeating the brand in each image description. Verify screen-reader structure, visible focus and actual horizontal scroll using arrow keys.

## Readable action context

The keyboard check led to two additional findings. At twice the text size, a 320-pixel page leaves the last letter of “something” on its own line. Also the existing gradient and code surface reduce the contrast of supporting text. One terminal label measured 2.64 to 1 and the phone introduction reached 4.15 to 1. Use the existing theme.tools panel and faint tokens, keep the glow behind the words, and fit the headings to narrow widths. Underline the inline reading link. Compare rendered backgrounds with the shared contrast function, including an unchanged control. Follow [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html).

At double text size the 1440-pixel view split the product name in the first heading. Give its column enough room for the longest word and let the adjacent code example scroll locally. At all breakpoints check the smaller context label above each destination heading against the sticky header. A visible heading alone can hide a clipped label.

## Local verification on 31 December 2026

- Before the repair, the public page measured 538 CSS pixels at a 320-pixel viewport. Only 61 of 203 pixels of the migration action were visible. The glow received the trial click at its center.
- With homepage SHA-256 `ac3250c859e721b9accf325c587f9ae68039f33be4231bbc51e9901a0e588395`, 96 standard and 72 enlarged activations reached the expected destinations in Chromium, Firefox and WebKit. Checks included keyboard, pointer and touch on supported browsers.
- The independent visual review confirmed the labels and headings remain visible without splitting the product name. At 200% text size the minimum clearance between a destination label and navigation was 33 CSS pixels. The example scroll regions moved locally under the arrow keys.
- Use the packed browser measurement helper to replay both geometry and pointer checks. The contrast of the terminal label measured 6.74 to 1 after repair. The scan used the shared theme contrast function. Pricing and telemetry stayed isolated. No scrape was requested.
- The shared menu fix has a separate adoption path. Verify that Escape restores focus and clears the panel before the public rollout. Never replace the existing assets with an unqualified package. These local checks do not establish a live release.
