# Restore the Crawl Cheap public web edge contract

**Architect:** Codex

**Architect Role:** assigned

The marketing Worker returns 404 for `/api/health` and the standard
`/og.png` asset. Add a small web-worker liveness handler and a byte-identical
copy of the existing advertised social image. Scope Worker-first routing to
the liveness URL and preserve normal asset handling. The public liveness
check identifies the marketing Worker independently of the API service.
