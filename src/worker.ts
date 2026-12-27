import * as Sentry from "@sentry/cloudflare";
import { z } from "zod";
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  isJsonContentType,
  originValidationResponse,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { createServer } from "./server.js";
import {
  parseAllowedEmailDomains,
  parseCommaList,
  verifyCloudflareAccessJwt,
} from "./cf-access.js";
import { anonymizeEventWithoutEmail, anonymizeSpanWithoutIdentity } from "./redaction.js";
import {
  classifyMcpMethod,
  classifyMcpRequest,
  classifyRoute,
  errorDropReason,
  isKnownMcpMethod,
  isMcpClientRejection,
  resolveClientFamily,
  rootSampleRate,
  statusClass,
  type McpRequestTelemetry,
  type TrackedRoute,
} from "./telemetry.js";
import { landingHtml, landingSecurityPolicy } from "./landing.js";
import { installSentrySdk } from "./sentry-sdk.js";
import type { Env } from "./env.js";

// Named members rather than the namespace, so the bundle drops the rest of the SDK.
installSentrySdk({
  captureException: Sentry.captureException,
  captureFeedback: Sentry.captureFeedback,
  getActiveSpan: Sentry.getActiveSpan,
  metrics: Sentry.metrics,
  withScope: Sentry.withScope,
  wrapMcpServerWithSentry: Sentry.wrapMcpServerWithSentry,
});

const SECURITY_HEADERS = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cache-Control": "no-store",
} as const;

const CORS_HEADERS = {
  ...SECURITY_HEADERS,
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Method, Mcp-Name, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
} as const;

function corsResponse(response: Response): Response {
  const patched = new Response(response.body, response);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    patched.headers.set(key, value);
  }
  return patched;
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function bearerAuthError(message: string, error: "invalid_request" | "invalid_token"): Response {
  const response = jsonError(message, 401);
  response.headers.set("WWW-Authenticate", `Bearer realm="plausible-mcp", error="${error}"`);
  return response;
}

function mcpRequestValidationResponse(
  request: Request,
  env: Env,
  route: TrackedRoute,
): Response | undefined {
  const allowedHostnames = parseCommaList(env.MCP_ALLOWED_HOSTNAMES);
  if (allowedHostnames.length === 0) {
    return jsonError("Server misconfigured: missing MCP hostname allowlist.", 500);
  }

  const hostRejection = hostHeaderValidationResponse(request, allowedHostnames);
  if (hostRejection) return hostRejection;

  const origin = request.headers.get("Origin");
  if (!origin) return undefined;

  if (route.group === "internal") {
    return originValidationResponse(request, parseCommaList(env.MCP_ALLOWED_ORIGIN_HOSTNAMES));
  }

  // /mcp has no ambient credentials (each caller sends their own Plausible key), so any
  // valid browser origin is allowed. The helper still rejects opaque and malformed ones.
  let originHostname = "";
  try {
    originHostname = new URL(origin).hostname;
  } catch {
    return originValidationResponse(request, []);
  }
  return originValidationResponse(request, originHostname ? [originHostname] : []);
}

/** The server settings an endpoint hands the MCP handler in its AuthInfo. */
const requestServerConfigSchema = z.object({
  apiKey: z.string(),
  baseUrl: z.string().optional(),
  defaultSiteId: z.string().optional(),
  recordToolIO: z.boolean(),
  allowSiteListing: z.boolean().optional(),
  enableFeedbackTool: z.boolean(),
});
type RequestServerConfig = z.infer<typeof requestServerConfigSchema>;

function buildAuthInfo(
  token: string,
  clientId: string,
  serverConfig: RequestServerConfig,
): AuthInfo {
  return {
    token,
    clientId,
    scopes: ["plausible:read"],
    extra: {
      recordMcpClientInfo: true,
      serverConfig,
    },
  };
}

// One handler owns the subscription bus; its factory still creates an isolated server per request.
const workerMcpHandler = createMcpHandler(
  ({ authInfo }) => {
    const serverConfig = requestServerConfigSchema.safeParse(authInfo?.extra?.serverConfig);
    if (!serverConfig.success) {
      throw new Error("Missing authenticated MCP server configuration.");
    }

    return createServer(serverConfig.data);
  },
  {
    legacy: "stateless",
    onerror: (error) => {
      if (!isMcpClientRejection(error)) Sentry.captureException(error);
    },
  },
);

function pathnameOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}

function sentryConfig(env: Env): Sentry.CloudflareOptions {
  return {
    // A secret, never hardcoded: forks deploy this public repo as-is, so a baked-in DSN
    // makes them report into its owner's Sentry project. Unset disables the SDK.
    dsn: env.SENTRY_DSN,
    release: env.SENTRY_RELEASE,
    // Streamed spans cannot be dropped after they start, so every noise rule is a
    // sampling decision made from the request line and headers (see rootSampleRate).
    tracesSampler: ({ parentSampled, normalizedRequest }) =>
      rootSampleRate({
        pathname: pathnameOf(normalizedRequest?.url),
        mcpMethod: normalizedRequest?.headers?.["mcp-method"] ?? null,
        requestMethod: normalizedRequest?.method,
        parentSampled,
      }),
    // v11 collects every category by default. Route, method and status carry the signal,
    // and /mcp callers are anonymous by design.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // The auto-instrumented rate limiter span records no outcome, so an allowed request
    // and a throttled one look the same; 429s stay visible in app.server.response. Matched
    // on origin because the span name embeds the binding name. beforeSendSpan cannot drop
    // a span: returning null there only logs a warning.
    ignoreSpans: [{ attributes: { "sentry.origin": "auto.faas.cloudflare.rate_limit" } }],
    // The SDK captures the request body and headers before any beforeSend* hook runs, and
    // dataCollection alone is not trusted to gate either, so the integrations are overridden
    // too. On /mcp the body is the caller's JSON-RPC envelope, whose params._meta carries
    // whatever their client volunteers.
    integrations: [
      Sentry.httpServerIntegration({ maxRequestBodySize: "none" }),
      Sentry.requestDataIntegration({
        include: {
          headers: false,
          data: false,
          cookies: false,
          ip: false,
          query_string: false,
        },
      }),
    ],
    // Only /internal sets an identity. Every other event loses its ingest-inferred client
    // IP, so /mcp traffic carries tool names and failures, never who made them.
    beforeSend(event) {
      anonymizeEventWithoutEmail(event);
      if (errorDropReason(event)) return null;
      return event;
    },
    beforeSendSpan(span) {
      anonymizeSpanWithoutIdentity(span);
      return span;
    },
  };
}

const MAX_INSPECTED_MCP_BODY_BYTES = 64 * 1024;

/** True when Content-Length declares a body small enough to safely clone and parse. */
function hasInspectableContentLength(request: Request): boolean {
  const contentLength = Number(request.headers.get("Content-Length"));
  return (
    Number.isSafeInteger(contentLength) &&
    contentLength > 0 &&
    contentLength <= MAX_INSPECTED_MCP_BODY_BYTES
  );
}

/**
 * Classify a small JSON-RPC POST that names no MCP method in a header, from a clone of its
 * body. Null when the request is anything else. Only the bounded classification leaves
 * here: never request ids, params, tool arguments, or unknown method names.
 */
async function classifyLegacyBody(request: Request): Promise<McpRequestTelemetry | null> {
  if (
    request.method !== "POST" ||
    !isJsonContentType(request.headers.get("Content-Type")) ||
    request.headers.get("Mcp-Method") ||
    !hasInspectableContentLength(request)
  ) {
    return null;
  }
  try {
    return classifyMcpRequest(await request.clone().json());
  } catch {
    return null;
  }
}

/** The bounded method classification the HTTP root span shares with its MCP child segment. */
async function inspectMcpRequest(request: Request): Promise<McpRequestTelemetry | null> {
  if (request.method !== "POST" || !isJsonContentType(request.headers.get("Content-Type"))) {
    return null;
  }
  const headerMethod = request.headers.get("Mcp-Method");
  return headerMethod ? classifyMcpMethod(headerMethod) : classifyLegacyBody(request);
}

/**
 * Give a legacy JSON-RPC POST the `Mcp-Method` header modern clients send, so the sampler
 * and every downstream classifier see one shape. Only known method names are copied.
 */
async function withMcpMethodHeader(request: Request): Promise<Request> {
  if (classifyRoute(new URL(request.url).pathname) === null) return request;
  const classified = await classifyLegacyBody(request);
  if (!classified || !isKnownMcpMethod(classified.method)) return request;
  const headers = new Headers(request.headers);
  headers.set("Mcp-Method", classified.method);
  return new Request(request, { headers });
}

async function rateLimited(request: Request, env: Env): Promise<Response | null> {
  if (!env.RATE_LIMITER) return null;
  const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const { success } = await env.RATE_LIMITER.limit({ key: clientIp });
  if (success) return null;
  const response = jsonError("Rate limit exceeded. Try again later.", 429);
  response.headers.set("Retry-After", "60");
  return response;
}

/**
 * Access-protected MCP endpoint (`/internal`) for managed connectors (e.g. Cowork).
 *
 * Cloudflare Access runs the OAuth 2.1 handshake with the client, then forwards each
 * request here with a `Cf-Access-Jwt-Assertion` header. This verifies that header (see
 * ./cf-access.ts) and serves MCP against the shared server-side Plausible API key. The
 * Worker itself runs no OAuth server.
 */
async function handleInternalMcp(request: Request, env: Env): Promise<Response> {
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) {
    return jsonError("Server misconfigured: missing Cloudflare Access verification config.", 500);
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) {
    // The request did not come through Access.
    return jsonError("Forbidden: missing Cloudflare Access assertion.", 403);
  }

  const allowedEmailDomains = parseAllowedEmailDomains(env.ALLOWED_EMAIL_DOMAIN);
  const identity = await verifyCloudflareAccessJwt(token, {
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
    aud: env.CF_ACCESS_AUD,
    allowedEmailDomains,
    allowedServiceTokenIds: parseCommaList(env.ALLOWED_SERVICE_TOKEN_IDS),
  });
  if (!identity) {
    return jsonError(
      `Forbidden: a valid identity in an allowed domain (${allowedEmailDomains.join(", ")}) is required.`,
      403,
    );
  }

  const subject = identity.kind === "user" ? identity.email : identity.clientId;
  Sentry.setUser(
    identity.kind === "user" ? { email: identity.email } : { username: identity.clientId },
  );

  if (!env.PLAUSIBLE_API_KEY) {
    return jsonError("Server misconfigured: missing shared Plausible API key.", 500);
  }

  const authInfo = buildAuthInfo(token, subject, {
    apiKey: env.PLAUSIBLE_API_KEY,
    baseUrl: env.PLAUSIBLE_BASE_URL,
    defaultSiteId: env.PLAUSIBLE_DEFAULT_SITE_ID,
    // Tool inputs and outputs are recorded on spans here, attributed to the identity set
    // above, to trace use of the shared key and its quota. They are analytics query
    // params and aggregate traffic numbers, not personal data. /mcp leaves this off:
    // that traffic is a third party's own data.
    recordToolIO: true,
    enableFeedbackTool: Boolean(env.SENTRY_DSN),
    allowSiteListing: false,
  });

  return workerMcpHandler.fetch(request, { authInfo });
}

/**
 * Bring-your-own-key MCP endpoint (`/mcp`) for header-capable clients (Claude Code,
 * Cursor, MCP Inspector). Each caller passes their own Plausible API key as a Bearer
 * token. Not Access-protected.
 */
async function handleDirectMcp(request: Request, env: Env): Promise<Response> {
  // A bare token with no scheme is rejected, so an accidentally pasted value fails loudly.
  const authHeader = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const apiKey = match?.[1]?.trim();

  if (!apiKey) {
    return bearerAuthError(
      "Missing or malformed Authorization header. Pass your Plausible API key as `Bearer <key>`. If your client can't send request headers, use Plausible's official MCP server at https://plausible.io/mcp, which signs in with OAuth.",
      "invalid_request",
    );
  }

  if (apiKey.length < 8) {
    return bearerAuthError("Invalid API key. Key is too short.", "invalid_token");
  }

  try {
    const authInfo = buildAuthInfo(apiKey, "plausible-api-key", {
      apiKey,
      baseUrl: env.PLAUSIBLE_BASE_URL,
      defaultSiteId: env.PLAUSIBLE_DEFAULT_SITE_ID,
      recordToolIO: false,
      enableFeedbackTool: Boolean(env.SENTRY_DSN),
    });
    return await workerMcpHandler.fetch(request, { authInfo });
  } catch (error) {
    Sentry.captureException(error);
    return jsonError("MCP request failed.", 500);
  }
}

/** What the Worker learned about a request to a tracked endpoint, for spans and metrics. */
interface TrackedRequest {
  tracked: TrackedRoute;
  clientFamily: string;
  mcpRequest: McpRequestTelemetry | null;
}

/**
 * Count one response on a tracked endpoint. Every attribute is low-cardinality, so the
 * counter is safe to group by. Untracked scanner routes never reach it.
 */
function recordResponseMetric(request: Request, response: Response, info: TrackedRequest): void {
  Sentry.metrics.count("app.server.response", 1, {
    attributes: {
      "http.request.method": request.method,
      "http.route": info.tracked.route,
      "app.route.group": info.tracked.group,
      "http.response.status_code": response.status,
      "app.response.status_class": statusClass(response.status),
      "app.client.family": info.clientFamily,
      "mcp.method.name": info.mcpRequest?.method ?? "unknown",
      "app.mcp.request.kind": info.mcpRequest?.kind ?? "unknown",
    },
  });
}

async function serveLanding(request: Request, env: Env, url: URL): Promise<Response> {
  const limited = await rateLimited(request, env);
  if (limited) return limited;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  return new Response(request.method === "HEAD" ? null : landingHtml(url.origin + "/mcp"), {
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": landingSecurityPolicy,
    },
  });
}

/**
 * Stamp the root request span with a bounded client family and route group, so traces
 * are groupable without relying on the caller-controlled mcp.client.name.
 */
function stampRootSpan(info: TrackedRequest): void {
  const span = Sentry.getActiveSpan();
  if (!span) return;
  span.setAttribute("http.route", info.tracked.route);
  span.setAttribute("app.route.group", info.tracked.group);
  span.setAttribute("app.client.family", info.clientFamily);
  if (info.mcpRequest) {
    span.setAttribute("mcp.method.name", info.mcpRequest.method);
    span.setAttribute("app.mcp.request.kind", info.mcpRequest.kind);
  }
}

/** Validate, rate-limit, classify and serve a request to /mcp or /internal. */
async function serveTracked(request: Request, env: Env, tracked: TrackedRoute): Promise<Response> {
  const clientFamily = resolveClientFamily(request.headers.get("User-Agent"));
  const rejected = mcpRequestValidationResponse(request, env, tracked);
  const earlyResponse = rejected ?? (await rateLimited(request, env));
  const info: TrackedRequest = {
    tracked,
    clientFamily,
    mcpRequest: earlyResponse ? null : await inspectMcpRequest(request),
  };
  stampRootSpan(info);
  const serve = tracked.group === "internal" ? handleInternalMcp : handleDirectMcp;
  const response = earlyResponse ?? (await serve(request, env));
  recordResponseMetric(request, response, info);
  return response;
}

const handler = {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" && url.hostname === env.LANDING_HOSTNAME) {
      return serveLanding(request, env, url);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const tracked = classifyRoute(url.pathname);
    // Untracked paths share the per-IP rate limit, and get no span attributes or metric.
    const response = tracked
      ? await serveTracked(request, env, tracked)
      : ((await rateLimited(request, env)) ?? jsonError("Not found.", 404));
    return corsResponse(response);
  },
} satisfies ExportedHandler<Env>;

export const workerHandler = { fetch: handler.fetch };

const sentryHandler = Sentry.withSentry(sentryConfig, handler);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return sentryHandler.fetch(await withMcpMethodHeader(request), env, ctx);
  },
} satisfies ExportedHandler<Env>;
