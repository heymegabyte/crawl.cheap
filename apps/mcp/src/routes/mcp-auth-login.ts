/**
 * Better Auth HTTP handler + a minimal `/login` page — the browser sign-in that
 * gates the authed MCP OAuth consent screen. ADDITIVE and isolated:
 *   - the Better Auth handler is served under `/api/mcp-auth/*` (its configured
 *     base path), which the keyless MCP (`/mcp`, `/v2/mcp*`) never uses;
 *   - `/login` is a tiny self-contained email+password form (plus Google/GitHub
 *     buttons shown only when those providers are configured) that posts to Better
 *     Auth and then returns the user to the OAuth `/authorize` flow via `return_to`.
 *
 * Mirrors pdf.kitchen/src/worker/routes/mcp-auth-login.ts (the estate reference).
 */
import { Hono } from 'hono';
import { createAuth, BETTER_AUTH_BASE_PATH } from '../auth/better-auth';
import type { Env } from '../env';

export const mcpAuthRoutes = new Hono<{ Bindings: Env }>();

/**
 * Mount the Better Auth handler. Better Auth owns every route under its base path
 * (`/api/mcp-auth/*`): `sign-in/email`, `sign-up/email`, `callback/:provider`,
 * `get-session`, `sign-out`, etc. We forward the raw request straight to it.
 */
mcpAuthRoutes.all(`${BETTER_AUTH_BASE_PATH}/*`, (c) => createAuth(c.env).handler(c.req.raw));

/**
 * The sign-in page the OAuth `/authorize` route redirects a signed-out client to
 * (with a `?return_to=` the AS appends). On successful Better Auth sign-in the
 * form navigates back to `return_to` so the consent screen can proceed.
 */
mcpAuthRoutes.get('/login', (c) => {
  const url = new URL(c.req.url);
  const returnTo = url.searchParams.get('return_to') ?? '/';
  // Only allow a same-origin relative return target (defense against open redirect).
  const safeReturnTo = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  const hasGoogle = Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
  const hasGithub = Boolean(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET);
  const base = BETTER_AUTH_BASE_PATH;

  const socialButtons = `${
    hasGoogle
      ? `<button type="button" class="social" data-provider="google">Continue with Google</button>`
      : ''
  }${
    hasGithub
      ? `<button type="button" class="social" data-provider="github">Continue with GitHub</button>`
      : ''
  }`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>Sign in · crawl.cheap</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #060610; color: #e7e7ef; font: 16px/1.5 system-ui, -apple-system, sans-serif; }
  main { width: 100%; max-width: 380px; padding: 2rem; }
  h1 { font-size: 1.5rem; margin: 0 0 .25rem; letter-spacing: -0.02em; }
  p.sub { margin: 0 0 1.5rem; color: #9a9ab0; font-size: .95rem; }
  label { display: block; font-size: .8rem; color: #9a9ab0; margin: .9rem 0 .35rem; }
  input { width: 100%; padding: .7rem .8rem; border-radius: 10px; border: 1px solid #23233a;
    background: #0b0b18; color: #e7e7ef; font-size: 1rem; }
  input:focus-visible { outline: 2px solid #00e5ff; outline-offset: 1px; border-color: #00e5ff; }
  button { width: 100%; margin-top: 1.1rem; padding: .75rem 1rem; border-radius: 10px; border: 0;
    background: #00e5ff; color: #04131a; font-weight: 700; font-size: 1rem; cursor: pointer; }
  button:focus-visible { outline: 2px solid #e7e7ef; outline-offset: 2px; }
  button.social { background: #11111f; color: #e7e7ef; border: 1px solid #23233a; margin-top: .6rem; }
  .row { display: flex; gap: .6rem; }
  .row button { margin-top: 1.1rem; }
  .muted { background: #11111f; color: #e7e7ef; border: 1px solid #23233a; }
  #msg { margin-top: 1rem; font-size: .9rem; min-height: 1.2em; }
  #msg.err { color: #ff8a8a; }
  #msg.ok { color: #6ee7a8; }
  .sep { margin: 1.3rem 0 .4rem; text-align: center; color: #55556e; font-size: .78rem; }
</style>
</head>
<body>
<main>
  <h1>Sign in to crawl.cheap</h1>
  <p class="sub">Authorize your MCP client to connect as your account.</p>
  <form id="f" autocomplete="on">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" required autocomplete="email" />
    <label for="password">Password</label>
    <input id="password" name="password" type="password" required autocomplete="current-password" minlength="8" />
    <div class="row">
      <button type="submit" id="signin">Sign in</button>
      <button type="button" id="signup" class="muted">Create account</button>
    </div>
  </form>
  ${socialButtons ? `<div class="sep">or</div>${socialButtons}` : ''}
  <div id="msg" role="status" aria-live="polite"></div>
</main>
<script>
  (function () {
    var base = ${JSON.stringify(base)};
    var returnTo = ${JSON.stringify(safeReturnTo)};
    var f = document.getElementById("f");
    var msg = document.getElementById("msg");
    function show(text, kind) { msg.textContent = text; msg.className = kind || ""; }
    async function post(path, body) {
      var res = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      var data = null;
      try { data = await res.json(); } catch (e) {}
      return { ok: res.ok, status: res.status, data: data };
    }
    async function go(path) {
      var email = document.getElementById("email").value.trim();
      var password = document.getElementById("password").value;
      if (!email || !password) { show("Enter an email and password.", "err"); return; }
      show("Working…");
      var r = await post(path, { email: email, password: password });
      if (r.ok) { show("Signed in. Redirecting…", "ok"); window.location.assign(returnTo); return; }
      var reason = (r.data && (r.data.message || r.data.error)) || ("Request failed (" + r.status + ")");
      show(reason, "err");
    }
    f.addEventListener("submit", function (e) { e.preventDefault(); go("/sign-in/email"); });
    document.getElementById("signup").addEventListener("click", function () { go("/sign-up/email"); });
    Array.prototype.forEach.call(document.querySelectorAll(".social"), function (btn) {
      btn.addEventListener("click", function () {
        var provider = btn.getAttribute("data-provider");
        var cb = window.location.origin + returnTo;
        show("Redirecting to " + provider + "…");
        post("/sign-in/social", { provider: provider, callbackURL: cb }).then(function (r) {
          var redirect = r.data && r.data.url;
          if (redirect) { window.location.assign(redirect); } else { show("Could not start " + provider + " sign-in.", "err"); }
        });
      });
    });
  })();
</script>
</body>
</html>`;
  return c.html(html, 200, { 'X-Robots-Tag': 'noindex, nofollow' });
});

export default mcpAuthRoutes;
