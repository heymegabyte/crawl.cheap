## Candidate batch behavior

Current upstream candidate c219853b documents a false default for the v2
ignoreInvalidURLs flag. The accepted November v2 pin documents true, and
the original Crawl Cheap route returned success for a mixed batch with an
omitted flag. The route regression reproduced this before implementation.

The candidate v2 schema defaults to false. The existing route then rejects
malformed URL strings before it calls threat-policy lookup, job registration,
or the runner. Explicit true keeps the existing skip-and-report behavior.
A valid batch also continues to start with the flag omitted. The fixtures
mock job registration and the runner so these checks perform no network
crawling or production work.

The current Crawl Cheap v1 omission behavior is retained for this v2 review.
The historical v1 upstream pin itself specifies false, so existing v1 drift
needs its own compatibility disposition. The accepted v1 and v2 files and
both production routes are outside this isolated candidate release.
