import type { BrowserQuickAction, WorkersAiBinding, EngineEnv } from '@crawlcheap/engine';
import type { CrawlCoordinator } from './crawl-do';
import type { ExtractCoordinator } from './extract-do';
import type { BrowserSession } from './browser-do';

/** Worker environment bindings + vars. All data-plane bindings are optional so the
 *  Worker deploys and serves the free static tier on a bare account. */
export interface Env {
  /** Unset in production. Select the reviewed upstream revision only on an isolated Worker. */
  FIRECRAWL_V2_REVISION?: string;
  BROWSER?: BrowserQuickAction;
  AI?: WorkersAiBinding;
  CF_ACCOUNT_ID?: string;
  CF_BROWSER_TOKEN?: string;
  /** Comma-separated accepted API keys (secret). Empty ⇒ demo-only. */
  API_KEYS?: string;
  /** "true" allows keyless rate-limited demo access to scrape/map/crawl. */
  DEMO_MODE?: string;
  USER_AGENT?: string;
  SERVICE_ORIGIN?: string;
  /** Web-search provider selection + keys (secrets on hosted; self-host sets its own). */
  SEARCH_PROVIDER?: string;
  EXA_API_KEY?: string;
  TAVILY_API_KEY?: string;
  /** Durable Object namespace backing async crawl + batch jobs. */
  CRAWL?: DurableObjectNamespace<CrawlCoordinator>;
  /** Durable Object namespace backing async extract jobs. */
  EXTRACT?: DurableObjectNamespace<ExtractCoordinator>;
  /** Durable Object namespace backing persistent interactive browser sessions. */
  BROWSER_SESSION?: DurableObjectNamespace<BrowserSession>;
  /** D1 — API keys + usage/credit ledger. */
  DB?: D1Database;
  /** R2 — screenshots + result artifacts; served via /assets/*. */
  ARTIFACTS?: R2Bucket;
  ASSET_BASE?: string;
  /** Vectorize — AI Search (semantic search over indexed content), per-key namespaces. */
  VECTORIZE?: VectorizeIndex;
  /** Secret used to HMAC-sign outbound crawl/batch webhooks. */
  WEBHOOK_SECRET?: string;
  /** Secret used to HMAC-sign Better Auth TT-SESSION tokens. */
  AUTH_SIGNING_SECRET?: string;
  /** Optional OAuth social provider credentials for Better Auth. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Set to "true" to prefer Cloudflare Browser Rendering /crawl REST API when credentials are present. */
  CF_CRAWL_ENABLED?: string;
  /** Sentry DSN (server-side `@sentry/cloudflare`) — estate observability baseline. */
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  SENTRY_RELEASE?: string;
  /** @theme.tools/telemetry 7-Rail Observability & Langfuse Safe (2500ms) credentials. */
  LANGFUSE_PUBLIC_KEY?: string;
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_HOST?: string;
  LANGFUSE_BASEURL?: string;
  POSTHOG_API_KEY?: string;
  POSTHOG_HOST?: string;
  GA_MEASUREMENT_ID?: string;
  GA_API_SECRET?: string;
  GTM_CONTAINER_ID?: string;
}

/** Project the Worker Env onto the engine's expected binding surface. */
export function engineEnv(env: Env): EngineEnv {
  return {
    BROWSER: env.BROWSER,
    AI: env.AI,
    CF_ACCOUNT_ID: env.CF_ACCOUNT_ID,
    CF_BROWSER_TOKEN: env.CF_BROWSER_TOKEN,
    USER_AGENT: env.USER_AGENT,
    SEARCH_PROVIDER: env.SEARCH_PROVIDER,
    EXA_API_KEY: env.EXA_API_KEY,
    TAVILY_API_KEY: env.TAVILY_API_KEY,
    ARTIFACTS: env.ARTIFACTS,
    ASSET_BASE: env.ASSET_BASE ?? env.SERVICE_ORIGIN,
    LANGFUSE_PUBLIC_KEY: env.LANGFUSE_PUBLIC_KEY,
    LANGFUSE_SECRET_KEY: env.LANGFUSE_SECRET_KEY,
    LANGFUSE_HOST: env.LANGFUSE_HOST,
    LANGFUSE_BASEURL: env.LANGFUSE_BASEURL,
    POSTHOG_API_KEY: env.POSTHOG_API_KEY,
    POSTHOG_HOST: env.POSTHOG_HOST,
    GA_MEASUREMENT_ID: env.GA_MEASUREMENT_ID,
    GA_API_SECRET: env.GA_API_SECRET,
    GTM_CONTAINER_ID: env.GTM_CONTAINER_ID,
    SENTRY_DSN: env.SENTRY_DSN,
    SENTRY_ENVIRONMENT: env.SENTRY_ENVIRONMENT,
    SENTRY_RELEASE: env.SENTRY_RELEASE,
  };
}
