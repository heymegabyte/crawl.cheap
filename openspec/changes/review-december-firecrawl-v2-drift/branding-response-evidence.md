## Branding response candidate

Rechecked the exact December v2 candidate SHA-256
`c219853b42176dc2361cfce8d969811d8678de1c6b452505bdb9bad57282cb3d`.
Its branding response adds optional brand name, font role, and nested logo
destination and label, and changes optional heading and body line heights
to numbers.

Local extraction already returns a brand name. The candidate adds the
observed logo URL, HTTP(S) link destination, and alt or accessibility label
under `branding.images`. The existing top-level logo remains available.
Focused tests cover relative URLs, missing image metadata, and exclusion of
non-web link destinations. The v2 route fixture exercises the actual engine
with a local HTML response and verifies the returned shape without outbound
requests.

The renderer does not populate font roles or numeric line heights. Inline
SVG discovery remains unverified. Product result conformance is a separate
remaining item. Current product output lacks the candidate's required title
and variants shape.
