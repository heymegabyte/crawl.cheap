#!/usr/bin/env node
/**
 * Machine-readable Firecrawl contract tests. Two independent checks against the
 * PINNED upstream OpenAPI (v1 + v2 — `packages/contracts/upstream/`):
 *
 *   1. COVERAGE — live-probe every documented operation (method-aware, with an
 *      intentionally-invalid body so nothing executes or bills) and classify each as
 *      SERVED (the route exists) vs NOT-SERVED (crawl.cheap returns "No such endpoint").
 *   2. CONFORMANCE — call a curated set of live endpoints and validate the response
 *      body against the documented 200 schema with a dependency-free OpenAPI-3.0
 *      validator ($ref / oneOf / anyOf / allOf / nullable / enum / required / types).
 *
 * Honest, no external deps, safe to run against prod. Writes e2e/contract/report.json.
 *
 *   node e2e/contract/run.mjs
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = process.env.API ?? 'https://api.crawl.cheap';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const UP = path.resolve(DIR, '../../packages/contracts/upstream');
const candidate = process.env.CONTRACT_V2_CANDIDATE;
const candidateSha = process.env.CONTRACT_V2_SHA256;
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(API).hostname);
if (candidate && (!loopback || !/^[a-f0-9]{64}$/u.test(candidateSha ?? ''))) {
  throw new Error('A candidate contract requires a loopback API and exact SHA-256');
}
const reportPath = process.env.CONTRACT_REPORT_PATH ?? path.join(DIR, 'report.json');
const identities = {};
function readSpec(version, file) {
  const bytes = fs.readFileSync(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (version === 'v2' && candidate && sha256 !== candidateSha) {
    throw new Error('Candidate OpenAPI SHA-256 does not match');
  }
  identities[version] = { sha256, bytes: bytes.length };
  return JSON.parse(bytes);
}
const SPECS = {
  v2: readSpec('v2', candidate ?? path.join(UP, 'v2-openapi.json')),
  v1: readSpec('v1', path.join(UP, 'v1-openapi.json')),
};
const UA = { 'user-agent': 'crawl-cheap-contract/1.0' };

// ---------- dependency-free OpenAPI 3.0 conformance validator ----------
function makeValidator(root) {
  const resolve = (s) => {
    let seen = 0;
    while (s && s.$ref && seen < 50) {
      const p = s.$ref.replace(/^#\//, '').split('/');
      let o = root;
      for (const k of p) o = o && o[k];
      s = o;
      seen++;
    }
    return s;
  };
  function validate(val, schema, at = '$', depth = 0, errs = []) {
    if (depth > 60 || errs.length > 40) return errs;
    schema = resolve(schema);
    if (!schema || typeof schema !== 'object') return errs;
    if (Array.isArray(schema.allOf))
      for (const s of schema.allOf) validate(val, s, at, depth + 1, errs);
    for (const key of ['oneOf', 'anyOf']) {
      if (Array.isArray(schema[key])) {
        let best = null;
        for (const s of schema[key]) {
          const e = [];
          validate(val, s, at, depth + 1, e);
          if (e.length === 0) return errs; // matched a branch
          if (best === null || e.length < best.length) best = e;
        }
        if (best && best.length) errs.push(`${at}: no ${key} branch matched (closest: ${best[0]})`);
        return errs;
      }
    }
    if (schema.enum && !schema.enum.some((e) => e === val))
      errs.push(`${at}: ${JSON.stringify(val)} not in enum`);
    const t = schema.type;
    if (t) {
      if (val === null) {
        if (!schema.nullable) errs.push(`${at}: null but not nullable`);
        return errs;
      }
      const ok =
        t === 'object'
          ? typeof val === 'object' && !Array.isArray(val)
          : t === 'array'
            ? Array.isArray(val)
            : t === 'integer'
              ? Number.isInteger(val)
              : t === 'number'
                ? typeof val === 'number'
                : t === 'string'
                  ? typeof val === 'string'
                  : t === 'boolean'
                    ? typeof val === 'boolean'
                    : true;
      if (!ok) {
        errs.push(`${at}: expected ${t}, got ${Array.isArray(val) ? 'array' : typeof val}`);
        return errs;
      }
      if (t === 'object' && val) {
        for (const req of schema.required || [])
          if (!(req in val)) errs.push(`${at}.${req}: required field missing`);
        if (schema.properties)
          for (const [k, ps] of Object.entries(schema.properties))
            if (k in val) validate(val[k], ps, `${at}.${k}`, depth + 1, errs);
      }
      if (t === 'array' && Array.isArray(val) && schema.items)
        for (let i = 0; i < Math.min(val.length, 5); i++)
          validate(val[i], schema.items, `${at}[${i}]`, depth + 1, errs);
    }
    return errs;
  }
  return { validate: (v, s) => validate(v, s, '$', 0, []), resolve };
}

function operations(spec) {
  const out = [];
  for (const [p, item] of Object.entries(spec.paths))
    for (const m of Object.keys(item))
      if (['get', 'post', 'put', 'patch', 'delete'].includes(m))
        out.push({ method: m.toUpperCase(), path: p, op: item[m] });
  return out.sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
}

async function issueKey() {
  const r = await fetch(`${API}/v2/keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...UA },
    body: '{}',
  });
  if (!r.ok) throw new Error('Contract key issuance returned HTTP ' + r.status);
  const j = await r.json();
  const key = j.apiKey || j.data?.apiKey;
  if (typeof key !== 'string' || !key) throw new Error('Contract key issuance returned no key');
  return key;
}

// Probe one operation: send its real method with an invalid/empty body so served
// routes reject (400/401/402/404-job) without executing, and unknown routes return
// the Hono notFound "No such endpoint" envelope.
async function probe(prefix, method, tmpl, key) {
  const filled = tmpl.replace(/\{[^}]+\}/g, 'x');
  const url = `${API}/${prefix}${filled}`;
  const init = {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...UA },
  };
  if (['POST', 'PUT', 'PATCH'].includes(method)) init.body = '{}';
  let status = 0,
    body = null;
  try {
    const r = await fetch(url, init);
    status = r.status;
    body = await r.json().catch(() => null);
  } catch (e) {
    return { served: false, status: 0, note: 'fetch failed: ' + e.message };
  }
  const notRouted =
    status === 404 && typeof body?.error === 'string' && /No such endpoint/i.test(body.error);
  return { served: !notRouted, status };
}

const report = {
  api: API,
  generatedFor: candidate ? 'firecrawl-openapi-candidate' : 'firecrawl-openapi-pin',
  identities,
  versions: {},
  coverage: {},
  conformance: [],
};
let pass = 0,
  fail = 0;
const ok = (n, c, x = '') => (
  c ? pass++ : fail++,
  console[c ? 'log' : 'error'](`  ${c ? '✓' : '✗'} ${n}${c ? '' : '  ' + x}`)
);

console.log(`\ncrawl.cheap × Firecrawl OpenAPI contract tests → ${API}\n`);
const key = await issueKey();
ok('issued a crawl.cheap key for authed probing', !!key);

for (const v of ['v2', 'v1']) {
  const spec = SPECS[v];
  report.versions[v] = {
    title: spec.info?.title,
    version: spec.info?.version,
    openapi: spec.openapi,
  };
  const ops = operations(spec);
  let served = 0;
  const rows = [];
  for (const o of ops) {
    const r = await probe(v, o.method, o.path, key);
    if (r.served) served++;
    rows.push({ op: `${o.method} ${o.path}`, served: r.served, status: r.status });
  }
  report.coverage[v] = { total: ops.length, served, rows };
  console.log(
    `\n${v.toUpperCase()} coverage: ${served}/${ops.length} documented operations are routed (SERVED).`,
  );
  const missing = rows.filter((r) => !r.served).map((r) => r.op);
  if (missing.length) console.log(`  not served (${missing.length}): ${missing.join(' · ')}`);
}

// ---------- live conformance against documented 200 schemas (v2) ----------
const V = makeValidator(SPECS.v2);
function schema200(pathKey, method) {
  const op = SPECS.v2.paths[pathKey]?.[method];
  return op?.responses?.['200']?.content?.['application/json']?.schema ?? null;
}
async function conform(
  label,
  pathKey,
  method,
  reqBody,
  verifyFixture = () => [],
  requestPath = pathKey.replace(/\{[^}]+\}/g, 'x'),
) {
  const sch = schema200(pathKey, method);
  if (!sch) {
    report.conformance.push({
      label,
      op: `${method.toUpperCase()} ${pathKey}`,
      status: null,
      conforms: false,
      diffs: ['no documented 200 schema'],
    });
    return ok(`${label}: documented 200 schema found`, false, 'no 200 schema in spec');
  }
  const init = {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...UA },
  };
  if (reqBody) init.body = JSON.stringify(reqBody);
  const r = await fetch(`${API}/v2${requestPath}`, init);
  const body = await r.json().catch(() => null);
  const errs =
    r.status === 200
      ? body
        ? [...V.validate(body, sch), ...verifyFixture(body)]
        : ['no JSON body']
      : [`Expected HTTP 200, received ${r.status}`];
  report.conformance.push({
    label,
    op: `${method.toUpperCase()} ${pathKey}`,
    status: r.status,
    conforms: errs.length === 0,
    diffs: errs.slice(0, 8),
  });
  ok(
    `${label} conforms to documented ${method.toUpperCase()} ${pathKey} 200 schema`,
    errs.length === 0,
    errs.slice(0, 4).join(' | '),
  );
  return body;
}

console.log('\nCONFORMANCE (live response vs pinned upstream 200 schema):');
await conform('scrape', '/scrape', 'post', { url: 'https://example.com', formats: ['markdown'] });
// The loopback harness controls the site fixture so optional fields must actually be present.
if (loopback && process.env.CONTRACT_FORMAT_FIXTURE === '1') {
  function verifyProductBranding({ data }) {
    const failures = [];
    if (data?.product?.variants?.[0]?.title !== 'Contract product') {
      failures.push('product fixture variant is missing');
    }
    if (data?.branding?.images?.logo !== 'https://example.com/logo.svg') {
      failures.push('branding fixture logo is missing');
    }
    return failures;
  }
  const result = await conform(
    'scrape-product-branding',
    '/scrape',
    'post',
    { url: 'https://example.com/contract-product', formats: ['product', 'branding'] },
    verifyProductBranding,
  );
  await conform(
    'scrape-product-branding-readback',
    '/scrape/{jobId}',
    'get',
    null,
    verifyProductBranding,
    `/scrape/${encodeURIComponent(result?.scrape_id ?? 'missing')}`,
  );
}
await conform('map', '/map', 'post', { url: 'https://example.com' });
await conform('search', '/search', 'post', { query: 'cloudflare workers', limit: 3 });
await conform('credit-usage', '/team/credit-usage', 'get', null);

// Focused check for the 2026-10-27 delta: the `attributes` format must return `data.attributes`
// rows ({selector, attribute, values[]}) and nothing else must regress in the static result.
console.log('\nFOCUSED (v2 2026-10-27 delta):');
{
  const r = await fetch(`${API}/v2/scrape`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...UA },
    // MDN has anchors and an <h1> with text (example.com has no anchors).
    body: JSON.stringify({
      url: 'https://developer.mozilla.org/en-US/',
      formats: [
        {
          type: 'attributes',
          selectors: [
            { selector: 'a', attribute: 'href' },
            { selector: 'h1', attribute: 'text' },
          ],
        },
      ],
      maxAge: 0,
    }),
  });
  const body = await r.json().catch(() => null);
  const rows = body?.data?.attributes;
  const [hrefRow, textRow] = rows ?? [];
  const okAttrs =
    r.status === 200 &&
    Array.isArray(rows) &&
    rows.length === 2 &&
    hrefRow.selector === 'a' &&
    hrefRow.attribute === 'href' &&
    Array.isArray(hrefRow.values) &&
    hrefRow.values.length > 0 &&
    textRow.selector === 'h1' &&
    textRow.attribute === 'text' &&
    textRow.values.length > 0;
  report.focused = [
    { label: 'attributes format returns data.attributes rows', ok: okAttrs, status: r.status },
  ];
  ok(
    'scrape {type:"attributes"} returns a selector/attribute/values row',
    okAttrs,
    JSON.stringify(body?.data?.attributes),
  );
}

fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(`\n${pass} passed, ${fail} failed · report → ${reportPath}\n`);

// Status gate (MEG-99 AC2): it is a real regression for a SERVED write operation (POST/PUT/
// DELETE) to answer 5xx, and for it to answer 2xx while the probe sent an intentionally empty
// body. Read-only GETs legitimately answer 200 with an empty list/summary and are recorded, not
// failed. Jobs are excluded because the probe substitutes `x` for ids and their 404 is expected.
const statusBreaks = [];
const statusNotes = [];
for (const [v, cov] of Object.entries(report.coverage))
  for (const r of cov.rows) {
    if (r.status === 0) {
      statusBreaks.push(`${v} ${r.op}: request failed before an HTTP response`);
      continue;
    }
    if (!r.served) continue;
    const method = r.op.split(' ')[0];
    if (r.status >= 500) statusBreaks.push(`${v} ${r.op} → ${r.status}`);
    else if (method !== 'GET' && r.status >= 200 && r.status < 300)
      statusBreaks.push(`${v} ${r.op} → ${r.status} on an empty body`);
    else if (method === 'GET' && r.status >= 200 && r.status < 300)
      statusNotes.push(`${v} ${r.op} → ${r.status}`);
  }
report.statusGate = {
  ok: statusBreaks.length === 0,
  breaks: statusBreaks,
  emptyList200: statusNotes,
};
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(
  `\nGATE (status, MEG-99 AC2): served operations ${statusNotes.length} empty 200 (read-only, ok) · ` +
    `${statusBreaks.length} breaks`,
);
ok(
  'every SERVED operation answered without 5xx or an unrequested 2xx write',
  statusBreaks.length === 0,
  statusBreaks.slice(0, 6).join(' | '),
);
console.log(`\n${pass} passed, ${fail} failed · report → ${reportPath}\n`);
// Report once, with the gate included.
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

// Gate on all conformance probes. Unimplemented routes remain visible in coverage.
const conformanceFailures = report.conformance.filter((c) => !c.conforms).length;
// Focused deltas gate too: a regression here is a real conformance break, not a coverage fact.
const focusedFails = (report.focused ?? []).filter((f) => !f.ok).length;
process.exitCode =
  conformanceFailures === 0 && focusedFails === 0 && statusBreaks.length === 0 ? 0 : 1;
