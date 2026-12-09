/**
 * Telemetry helpers shared by the Worker's Sentry config (src/worker.ts).
 *
 * The bigger picture: this Worker is a public endpoint, so most of what Sentry
 * sees is not our users. Two failure modes dominate production data:
 *
 *  1. Volume/health was being read off 100%-sampled raw spans, so vulnerability
 *     scanners (`/.env`, `/wp-admin`, `/.git/config`) and an uptime monitor doing
 *     ~85k `initialize` calls buried the ~3k real tool calls. Counting belongs in
 *     cheap, bounded *metrics*; spans are for debugging one request.
 *  2. "Traffic by client" was grouped on the MCP `clientInfo.name`, which is both
 *     caller-controlled (a monitor self-reports "healthcheck") and only present on
 *     the `initialize` message — so every follow-up call bucketed as "(no value)".
 *
 * These functions fix both: a bounded client-family derived from the User-Agent
 * (present on every request), a route allow-list so scanner noise is never a
 * tracked signal, and a drop rule for handshake/keepalive noise. They are pure
 * (no Cloudflare/Sentry globals) so they live in the Node tsconfig and are
 * unit-tested like redaction.ts; worker.ts owns the Sentry-specific wiring.
 */

import { UnsupportedProtocolVersionError } from "@modelcontextprotocol/server";
import type { Event } from "@sentry/cloudflare";
import { z } from "zod";
import type { JsonValue } from "./json.js";

export type RouteGroup = "mcp" | "internal";
export type McpRequestKind = "heartbeat" | "tool_call" | "control" | "unknown";

export interface McpRequestTelemetry {
  /** Protocol method normalized to a fixed allow-list. */
  method: string;
  kind: McpRequestKind;
}

export interface TrackedRoute {
  group: RouteGroup;
  /** Normalized template — safe as a low-cardinality metric/span dimension. */
  route: string;
}

/**
 * Fraction of MCP handshake/keepalive noise (`server/discover`, `ping`, `tools/list`,
 * healthcheck `initialize`) to keep as spans. We drop the rest: at 100% protocol
 * ceremony was ~90% of all spans. Keeping a thin sample preserves a heartbeat in Trace
 * Explorer without the flood. Metrics (see recordResponseMetric in worker.ts) still
 * count 100% of these requests, so uptime/volume dashboards are unaffected.
 */
export const HEARTBEAT_SPAN_KEEP_RATE = 0.01;

const KNOWN_MCP_METHODS = new Set([
  "initialize",
  "server/discover",
  "ping",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/templates/list",
  "resources/read",
  "resources/subscribe",
  "resources/unsubscribe",
  "prompts/list",
  "prompts/get",
  "completion/complete",
  "logging/setLevel",
  "roots/list",
  "sampling/createMessage",
  "elicitation/create",
  "subscriptions/listen",
  "notifications/initialized",
  "notifications/cancelled",
  "notifications/progress",
  "notifications/roots/list_changed",
]);

/** Normalize a protocol method from an MCP HTTP header or JSON-RPC request. */
export function classifyMcpMethod(rawMethod: string): McpRequestTelemetry {
  const method = KNOWN_MCP_METHODS.has(rawMethod) ? rawMethod : "other";

  if (method === "ping" || method === "server/discover") {
    return { method, kind: "heartbeat" };
  }
  if (method === "tools/call") return { method, kind: "tool_call" };

  return {
    method,
    kind: method === "other" ? "unknown" : "control",
  };
}

const jsonRpcRequest = z.object({ method: z.string().min(1) });
const healthcheckInitialize = z.object({
  params: z.object({ clientInfo: z.object({ name: z.literal("healthcheck") }) }),
});

/**
 * Extract only bounded protocol metadata from an already-parsed JSON-RPC body.
 * Request ids, params, tool arguments, and caller-defined method names are ignored.
 */
export function classifyMcpRequest(payload: JsonValue): McpRequestTelemetry {
  if (Array.isArray(payload)) return { method: "batch", kind: "control" };
  const request = jsonRpcRequest.safeParse(payload);
  if (!request.success) return { method: "unknown", kind: "unknown" };
  const classified = classifyMcpMethod(request.data.method);
  if (classified.method === "initialize" && healthcheckInitialize.safeParse(payload).success) {
    return { method: classified.method, kind: "heartbeat" };
  }
  return classified;
}

/**
 * Map a request path to one of our two real endpoints, or null for anything else.
 * Everything else the public hostname receives is internet background radiation —
 * scanners probing `/.env`, `/wp-admin`, `/.git/config`, `favicon.ico`, `/`, etc.
 * Returning null lets callers skip metrics and drop the transaction, so that noise
 * never becomes a tracked signal.
 */
export function classifyRoute(pathname: string): TrackedRoute | null {
  if (pathname === "/internal" || pathname.startsWith("/internal/")) {
    return { group: "internal", route: "/internal" };
  }
  if (pathname === "/mcp" || pathname.startsWith("/mcp/")) {
    return { group: "mcp", route: "/mcp" };
  }
  return null;
}

/** True for `/mcp/<more>` and `/internal/<more>`; false for the endpoints themselves. */
export function isTrackedSubpath(pathname: string): boolean {
  return /^\/(?:mcp|internal)\/.+/.test(pathname);
}

/** `200` -> `"2xx"`. Low-cardinality status bucket for metrics. */
export function statusClass(status: number): string {
  return `${Math.floor(status / 100)}xx`;
}

/**
 * Bucket the User-Agent into a fixed, low-cardinality set of client families.
 *
 * Deliberately NOT the MCP `clientInfo.name` the SDK records on `mcp.client.name`:
 * that only rides the `initialize` message (so it's null on every ping/tool call
 * against this stateless per-request server) and is a free-form, caller-controlled
 * string (monitors send "healthcheck", scanners send anything) — unbounded
 * cardinality a dashboard dimension must not trust. The User-Agent is on every
 * request; bucketed here it is bounded and safe to group by. The raw
 * `mcp.client.name` still rides `initialize` spans for per-trace deep dives.
 *
 * Tradeoff: SDK/proxy-based clients (mcp-remote, bare fetch) expose a generic UA
 * and collapse into `mcp-remote`/`node`/`python`/`other` rather than a product
 * name. That's the intended cost of a bounded dimension.
 */
/** Client families by user agent, lowercased. The first match wins, so order matters. */
const CLIENT_FAMILIES = [
  { family: "claude-code", matches: (ua: string) => ua.startsWith("claude-code/") },
  { family: "cursor", matches: (ua: string) => ua.startsWith("cursor/") },
  { family: "codex", matches: (ua: string) => ua.includes("codex") },
  { family: "mcp-remote", matches: (ua: string) => ua.includes("mcp-remote") },
  {
    family: "claude",
    matches: (ua: string) =>
      ua.startsWith("claude-user") || ua.includes("claude-ai") || ua.includes("anthropic"),
  },
  { family: "openai", matches: (ua: string) => ua.includes("openai") },
  { family: "go", matches: (ua: string) => ua.startsWith("go-http-client/") },
  {
    family: "java",
    matches: (ua: string) => ua.startsWith("java") || ua.startsWith("reactornetty/"),
  },
  {
    family: "python",
    matches: (ua: string) =>
      ua.startsWith("python") || ua.startsWith("aiohttp/") || ua.includes("httpx"),
  },
  {
    family: "node",
    matches: (ua: string) =>
      ua === "node" ||
      ua.startsWith("node-fetch/") ||
      ua.startsWith("undici") ||
      ua.startsWith("bun/"),
  },
] as const;

export function resolveClientFamily(userAgent: string | null | undefined): string {
  if (!userAgent) return "unknown";
  const ua = userAgent.toLowerCase();
  return CLIENT_FAMILIES.find(({ matches }) => matches(ua))?.family ?? "other";
}

// --- Expected error filtering (beforeSend) -----------------------------------

/** The part of a Sentry error event that the drop rules read. */
export type ErrorEventLike = Pick<Event, "exception">;
type SentryException = NonNullable<NonNullable<Event["exception"]>["values"]>[number];

/**
 * Drop expected protocol rejections that the MCP SDK reports through its error hook.
 * The transport already answers these itself (406 for a GET or POST whose Accept
 * header leaves out a type the transport needs, 400 with a JSON-RPC -32700 for an
 * unparseable POST body — scanners and curl probes),
 * and both responses are still counted by `app.server.response`; neither is an
 * application exception that needs an issue in Sentry.
 *
 * The transport reports the unparseable body two ways: MCP SDK 2.0 wrapped it in a
 * "Parse error" message, while 2.1 hands the hook the raw `SyntaxError` from
 * `JSON.parse`, whose text varies with the input, before answering the same 400.
 */
export function errorDropReason(event: ErrorEventLike): string | null {
  for (const exception of event.exception?.values ?? []) {
    const reason = mcpTransportDropReason(exception);
    if (reason) return reason;
  }
  return null;
}

const NOT_ACCEPTABLE_MESSAGES = new Set([
  "Not Acceptable: Client must accept text/event-stream",
  "Not Acceptable: Client must accept both application/json and text/event-stream",
]);

const PARSE_ERROR_MESSAGES = new Set([
  "Parse error: Invalid JSON",
  "Parse error: Invalid JSON-RPC message",
]);

function mcpTransportDropReason(exception: SentryException): string | null {
  if (exception.mechanism?.type !== "auto.ai.mcp_server") return null;
  const fromTransport = exception.mechanism.data?.["error_type"] === "transport";
  const value = exception.value ?? "";
  if (NOT_ACCEPTABLE_MESSAGES.has(value) && fromTransport) return "mcp-missing-accept";
  const parseError =
    PARSE_ERROR_MESSAGES.has(value) ||
    (exception.type === "SyntaxError" && fromTransport);
  return parseError ? "mcp-body-parse-error" : null;
}

/**
 * True for the client rejections that `createMcpHandler` passes to its `onerror` next to
 * real faults: an unsupported protocol revision, a failed header or envelope check, or a
 * wrong content type. The handler already answers each with a 4xx that
 * `app.server.response` counts. Faults it answers with a 500, and refused
 * `subscriptions/listen` calls, which it answers with HTTP 200, fall through to capture.
 */
export function isMcpClientRejection(error: Error): boolean {
  return (
    error instanceof UnsupportedProtocolVersionError ||
    error.message.startsWith("Rejected ") ||
    error.message.startsWith("Unsupported Media Type")
  );
}

// --- Root span sampling (tracesSampler) ---------------------------------------

/**
 * Control methods sampled like heartbeats. The listings return instantly and identically
 * on every connect. A `subscriptions/listen` span lasts as long as its stream stays open,
 * often close to an hour, so at 100% it buried request latency under connection lifetime.
 */
const LOW_SIGNAL_MCP_METHODS = new Set([
  "initialize",
  "tools/list",
  "resources/list",
  "resources/templates/list",
  "subscriptions/listen",
]);

export interface RootSpanSampleInput {
  /** Request pathname, or null when the URL could not be parsed. */
  pathname: string | null;
  /** Raw `Mcp-Method` request header, or null when absent. */
  mcpMethod: string | null;
  /** HTTP request method, when known. */
  requestMethod?: string;
  /** Sampling decision of the enclosing root span, when this span has one. */
  parentSampled?: boolean;
}

/**
 * Sample rate for a root span, decided when it starts. Streamed spans cannot be
 * dropped once started, so every noise rule is a rate here: 0 for scanner routes,
 * sub-paths with no MCP method (`/mcp/actuator/heapdump`), and the two handshake
 * notifications; HEARTBEAT_SPAN_KEEP_RATE for keepalives, handshake listings,
 * `subscriptions/listen` streams, and GET probes for a server-sent event stream;
 * 1 for everything else. An MCP child segment passes its parent's decision through so
 * root and child are kept or dropped together.
 * `app.server.response` still counts 100% of requests.
 */
export function rootSampleRate(input: RootSpanSampleInput): number {
  if (input.parentSampled !== undefined) return Number(input.parentSampled);
  if (input.pathname === null) return 1;
  if (classifyRoute(input.pathname) === null) return 0;
  if (isTrackedSubpath(input.pathname) && input.mcpMethod === null) return 0;
  if (input.mcpMethod === null) {
    // The transport answers a GET with 405: there is no standalone event stream.
    return input.requestMethod === "GET" ? HEARTBEAT_SPAN_KEEP_RATE : 1;
  }
  return mcpMethodSampleRate(input.mcpMethod);
}

const UNSAMPLED_NOTIFICATIONS = new Set([
  "notifications/initialized",
  "notifications/roots/list_changed",
]);

function mcpMethodSampleRate(mcpMethod: string): number {
  const classified = classifyMcpMethod(mcpMethod);
  if (UNSAMPLED_NOTIFICATIONS.has(classified.method)) return 0;
  if (classified.kind === "heartbeat" || LOW_SIGNAL_MCP_METHODS.has(classified.method)) {
    return HEARTBEAT_SPAN_KEEP_RATE;
  }
  return 1;
}

/** True for every method name `classifyMcpMethod` normalizes rather than folding to "other". */
export function isKnownMcpMethod(rawMethod: string): boolean {
  return KNOWN_MCP_METHODS.has(rawMethod);
}
