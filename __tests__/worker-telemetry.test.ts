import { describe, it, expect, vi, beforeEach } from "vitest";
import { clearCertsCache } from "../src/cf-access.js";
import { HEARTBEAT_SPAN_KEEP_RATE } from "../src/telemetry.js";
import type { Env } from "../src/env.js";
import {
  executionContext,
  exportedSpans,
  instrumentedFetch,
  makeValidJwt,
  mcpPost,
  stubUpstream,
  timeseries,
  workerClient,
  WORKER_ENV,
} from "./worker-fixtures.js";

const SENTRY_ENV = {
  ...WORKER_ENV,
  PLAUSIBLE_API_KEY: "shared-test-key",
  SENTRY_DSN: "https://public@sentry.example/1",
} satisfies Env;

describe("Worker telemetry", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearCertsCache();
  });

  it("keeps Sentry tool spans and recordToolIO gating on modern requests", async () => {
    const { jwt, jwk } = await makeValidJwt();
    const { envelopes, plausibleUrls } = stubUpstream(jwk);
    const { ctx, drain } = executionContext();
    const send = instrumentedFetch(SENTRY_ENV, ctx);

    await workerClient(
      "/internal",
      { "Cf-Access-Jwt-Assertion": jwt },
      { send, modern: true, info: { name: "sentry-modern-test", version: "0.0.1" } },
    ).use((client) => client.callTool(timeseries));

    await drain();
    const recorded = envelopes.join("\n");
    const internalSpans = exportedSpans(envelopes);
    expect(internalSpans.map((span) => span["sentry.op"])).toEqual(
      expect.arrayContaining(["mcp.server", "http.server"]),
    );
    expect(internalSpans.some((span) => span.is_segment)).toBe(true);
    expect(recorded).not.toContain('"type":"transaction"');
    expect(internalSpans).toContainEqual(
      expect.objectContaining({
        "mcp.method.name": "tools/call",
        "mcp.client.name": "sentry-modern-test",
        "mcp.request.argument.site_id": '"example.com"',
      }),
    );
    expect(internalSpans.some((span) => "mcp.tool.result.content" in span)).toBe(true);
    // Positive control for the anonymous checks below: /internal does attribute the caller.
    expect(internalSpans).toContainEqual(
      expect.objectContaining({ "user.email": "user@sentry.io" }),
    );
    expect(recorded).not.toContain(jwt);
    expect(recorded).not.toContain("shared-test-key");

    envelopes.length = 0;
    plausibleUrls.length = 0;
    const privateSite = { site_id: "private.example", date_range: "7d" };
    await workerClient(
      "/mcp?subject=query-canary-456",
      {
        Authorization: "Bearer private-test-key",
        // Stands in for the client-identity headers real callers send. It matches
        // none of the SDK's sensitive-key snippets, so nothing upstream filters it.
        "X-Openai-Subject": "subject-canary-123",
        "User-Agent": "ua-canary-789",
      },
      {
        send,
        modern: true,
        info: { name: "sentry-byok-test", version: "0.0.1", title: "title-canary-abc" },
      },
    ).use(async (client) => {
      const goals = await client.callTool({
        name: "get_site_metadata",
        arguments: {
          site_id: "discovery-canary.example",
          kind: "goals",
          after: "private-cursor-123",
        },
        _meta: { traceparent: "00-12121212121212121212121212121212-abababababababab-01" },
      });
      expect(goals.structuredContent).toMatchObject({ goals: [] });
      await client.callTool({ name: "get_timeseries", arguments: privateSite });
      // Feedback events bypass beforeSend entirely, so they exercise a different
      // redaction path than the tool call above.
      await client.callTool({
        name: "send_feedback",
        arguments: {
          task: "Check weekly traffic",
          kind: "confusing",
          impact: "friction",
          description: "The error for key private-test-key was not specific enough.",
        },
      });
    });
    // A legacy client sends clientInfo through the initialize handshake, which the Sentry
    // SDK stores per transport and turns into mcp.client.* attributes on its own — a
    // different source than recordMcpClientInfo, which reads the modern _meta envelope.
    await workerClient(
      "/mcp",
      { Authorization: "Bearer private-test-key" },
      {
        send,
        info: { name: "legacy-canary@example.com", version: "0.0.1", title: "title-canary-abc" },
      },
    ).use((client) => client.callTool({ name: "get_timeseries", arguments: privateSite }));

    await drain();
    const anonymous = envelopes.join("\n");
    const anonymousSpans = exportedSpans(envelopes);
    expect(anonymousSpans.some((span) => span["mcp.method.name"] === "tools/call")).toBe(true);
    expect(anonymous).not.toContain("mcp.request.argument.site_id");
    expect(anonymous).not.toContain('"mcp.tool.result.content":');
    expect(anonymous).not.toContain("private.example");
    expect(anonymous).toContain("get_site_metadata");
    expect(plausibleUrls[0]?.searchParams.get("site_id")).toBe("discovery-canary.example");
    expect(plausibleUrls[0]?.searchParams.get("after")).toBe("private-cursor-123");
    expect(anonymous).toContain("/api/v1/sites/goals");
    expect(anonymous).toContain("12121212121212121212121212121212");
    expect(anonymous).not.toContain("discovery-canary.example");
    expect(anonymous).not.toContain("private-cursor-123");
    expect(anonymous).not.toContain("private-test-key");
    // mcp.client.name/version are recorded on both endpoints — a client library
    // name and version identify software, not the person using it.
    expect(anonymousSpans.some((span) => span["mcp.client.name"] === "sentry-byok-test")).toBe(
      true,
    );
    // Positive control: the feedback submission really did reach the transport, so the
    // canary assertions below are checking a populated envelope rather than an empty one.
    expect(anonymous).toContain("send_feedback");
    expect(anonymous).not.toContain("subject-canary-123");
    expect(anonymous).not.toContain("x_openai_subject");
    expect(anonymous).not.toContain("query-canary-456");
    expect(anonymous).not.toContain("ua-canary-789");
    // The SDK writes mcp.client.title from the transport's own clientInfo, independently
    // of recordMcpClientInfo, so suppressing it at the source is not enough.
    expect(anonymous).not.toContain("title-canary-abc");
    // mcp.client.name is kept, but sanitizeClientAttribute replaces a value shaped like a
    // person rather than a piece of software — including on the SDK's own write path.
    expect(anonymous).not.toContain("legacy-canary@example.com");
    expect(anonymousSpans.some((span) => span["mcp.client.name"] === "[redacted]")).toBe(true);
    // The SDK derives no user.* here today, so this guards a future SDK change; the
    // stripping itself is covered by redaction.test.ts "anonymizeSpanWithoutIdentity".
    expect(
      anonymousSpans.flatMap((span) => Object.keys(span).filter((key) => key.startsWith("user."))),
    ).toEqual([]);
  });

  it("samples heartbeat spans at the keep-rate and keeps tool calls, with or without Mcp-Method", async () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { envelopes } = stubUpstream();
    const { ctx, drain } = executionContext();
    const send = instrumentedFetch(SENTRY_ENV, ctx);
    const byok = { Authorization: "Bearer private-test-key" };
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };

    /** The spans Sentry received for one request. */
    const spansFor = async (request: Request) => {
      await (await send(request)).text();
      await drain();
      return exportedSpans(envelopes.splice(0));
    };

    expect(await spansFor(mcpPost("/mcp", { ...byok, "Mcp-Method": "ping" }, ping))).toEqual([]);
    // A legacy client sends no Mcp-Method header, so the Worker reads the method from the body.
    expect(await spansFor(mcpPost("/mcp", byok, ping))).toEqual([]);

    // A legacy client calling a real tool is still classified and always kept.
    const toolSpans = await spansFor(
      mcpPost("/mcp", byok, { jsonrpc: "2.0", id: 1, method: "tools/call", params: timeseries }),
    );
    expect(toolSpans.some((span) => span["mcp.method.name"] === "tools/call")).toBe(true);
    expect(toolSpans.some((span) => span.is_segment)).toBe(true);

    // Below the keep-rate, the same legacy ping is kept: it is sampled, not dropped.
    randomSpy.mockReturnValue(HEARTBEAT_SPAN_KEEP_RATE / 2);
    expect(await spansFor(mcpPost("/mcp", byok, ping))).toContainEqual(
      expect.objectContaining({ "mcp.method.name": "ping" }),
    );
  });

  // Regression (2a69caf): a failure inside the MCP handler reached no one. Plausible base URLs
  // must be HTTPS, so an HTTP one makes server creation throw inside the handler.
  it("reports a failure inside the MCP handler to Sentry and answers a JSON-RPC error", async () => {
    const upstream = stubUpstream();
    const { ctx, drain } = executionContext();
    const env = { ...SENTRY_ENV, PLAUSIBLE_BASE_URL: "http://plausible.example" };

    const response = await instrumentedFetch(
      env,
      ctx,
    )(mcpPost("/mcp", { Authorization: "Bearer key-aaaa-1111" }));
    await drain();

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: -32603 } });
    const events = upstream.envelopes.filter((envelope) => envelope.includes('"type":"event"'));
    expect(events.join("\n")).toContain("baseUrl must use HTTPS");
    expect(upstream.envelopes.join("\n")).not.toContain("key-aaaa-1111");
  });

  // Regression (74147fe): a client fault, reported as a Sentry issue on every such request.
  it("answers 406 without a Sentry issue when a POST does not accept event streams", async () => {
    const upstream = stubUpstream();
    const { ctx, drain } = executionContext();

    const response = await instrumentedFetch(
      SENTRY_ENV,
      ctx,
    )(mcpPost("/mcp", { Accept: "application/json", Authorization: "Bearer key-aaaa-1111" }));
    await drain();

    expect(response.status).toBe(406);
    expect(upstream.envelopes.filter((envelope) => envelope.includes('"type":"event"'))).toEqual(
      [],
    );
  });
});
