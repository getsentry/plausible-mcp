import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  anonymizeEventWithoutEmail,
  anonymizeSpanWithoutIdentity,
  sanitizeClientAttribute,
  stripRequestAttributes,
  stripUrlQuery,
  type RedactableEvent,
  type SentryAttributes,
} from "../src/redaction.js";
import { z } from "zod";

/** A user field as Sentry may hold it: absent, empty, or set. */
const identityField = fc.option(fc.constantFrom("", "user@sentry.io", "svc123.access"), {
  nil: undefined,
});

describe("anonymizeEventWithoutEmail", () => {
  // Regression (6e8e268): a service token has a username and no email, and was anonymized.
  it("keeps the user and tool input exactly when the event has an email or a username", async () => {
    await fc.assert(
      fc.property(identityField, identityField, fc.boolean(), (email, username, hasUser) => {
        const user = { ip_address: "2a06:98c0::1", email, username };
        const data = {
          method: "tools/call",
          params: { arguments: { site_id: "private.example" } },
        };
        const event: RedactableEvent = { ...(hasUser && { user: { ...user } }), request: { data } };

        anonymizeEventWithoutEmail(event);

        const identified = hasUser && Boolean(email || username);
        expect(event).toEqual(
          identified ? { user, request: { data } } : { user: { ip_address: null }, request: {} },
        );
      }),
    );
  });

  it("strips header span attributes even on an authenticated event", () => {
    const authenticated: RedactableEvent = {
      user: { email: "user@sentry.io" },
      contexts: {
        trace: {
          data: {
            "http.request.header.x_openai_subject": "user-123",
            "mcp.client.name": "claude",
          },
        },
      },
      spans: [{ data: { "http.response.header.set_cookie": "id=1" } }],
    };

    anonymizeEventWithoutEmail(authenticated);

    expect(authenticated.contexts?.trace?.data).toEqual({ "mcp.client.name": "claude" });
    expect(authenticated.spans?.[0].data).toEqual({});
  });

  it("filters every credential header, whatever its case, and keeps the others", async () => {
    const credential = fc
      .tuple(
        fc.constantFrom(
          "authorization",
          "cookie",
          "cf-access-jwt-assertion",
          "cf-access-client-id",
          "proxy-authorization",
          "set-cookie",
        ),
        fc.boolean(),
      )
      .map(([name, upper]) => (upper ? name.toUpperCase() : name));
    const other = fc.constantFrom("accept", "content-type", "mcp-method", "x-request-id");
    await fc.assert(
      fc.property(
        fc.dictionary(credential, fc.string()),
        fc.dictionary(other, fc.string()),
        fc.boolean(),
        (secrets, rest, identified) => {
          const headers = { ...rest, ...secrets };
          const event: RedactableEvent = {
            user: identified ? { email: "user@sentry.io" } : { ip_address: "203.0.113.9" },
            request: { headers: { ...headers } },
          };

          anonymizeEventWithoutEmail(event);

          for (const name of Object.keys(secrets))
            expect(event.request?.headers?.[name]).toBe("[Filtered]");
          for (const [name, value] of Object.entries(rest))
            expect(event.request?.headers?.[name]).toBe(value);
        },
      ),
    );
  });
});

describe("stripRequestAttributes", () => {
  it("removes header, user-agent and query attributes and leaves other keys alone", () => {
    const data: SentryAttributes = {
      "http.request.header.x_openai_subject": "user-123",
      "http.response.header.set_cookie": "id=1",
      "user_agent.original": "SomeClient/1.0 (user@example.com)",
      "mcp.client.title": "Ada's Work Laptop",
      "mcp.client.name": "some-client",
      "mcp.client.version": "1.2.3",
      "url.query": "?subject=user@example.com",
      "url.full": "https://example.com/mcp?subject=user@example.com",
      "url.path": "/mcp",
      "mcp.tool.name": "get_breakdown",
    };

    stripRequestAttributes(data);

    expect(data).toEqual({
      "url.full": "https://example.com/mcp",
      "url.path": "/mcp",
      "mcp.client.name": "some-client",
      "mcp.client.version": "1.2.3",
      "mcp.tool.name": "get_breakdown",
    });
  });

  it("cuts any URL at its first ? or #, and cutting again changes nothing", async () => {
    await fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: true, withFragments: true }), (url) => {
        const stripped = stripUrlQuery(url);
        expect(stripped).toBe(url.split(/[?#]/)[0]);
        expect(stripped).not.toMatch(/[?#]/);
        expect(stripUrlQuery(stripped)).toBe(stripped);
      }),
    );
  });

  // Any caller-controlled attribute map: no header, user agent, title or query survives,
  // and stripping twice gives the same result as stripping once.
  it("removes every caller-controlled request attribute from any attribute map", async () => {
    const key = fc.oneof(
      fc
        .constantFrom("http.request.header.", "http.response.header.", "HTTP.Request.Header.")
        .chain((prefix) => fc.string({ minLength: 1, maxLength: 12 }).map((name) => prefix + name)),
      fc.constantFrom(
        "user_agent.original",
        "mcp.client.title",
        "url.query",
        "url.path",
        "mcp.tool.name",
      ),
      fc.string({ maxLength: 12 }),
    );
    const value = fc.oneof(fc.string(), fc.webUrl({ withQueryParameters: true }), fc.integer());
    await fc.assert(
      fc.property(
        fc.dictionary(key, value),
        fc.option(fc.webUrl({ withQueryParameters: true }), { nil: undefined }),
        (input, url) => {
          const data: SentryAttributes = { ...input, ...(url && { "url.full": url }) };
          stripRequestAttributes(data);

          for (const k of Object.keys(data)) {
            expect(k.toLowerCase()).not.toMatch(/^http\.(request|response)\.header\./);
          }
          for (const k of ["user_agent.original", "mcp.client.title", "url.query"]) {
            expect(data).not.toHaveProperty(k);
          }
          expect(z.string().safeParse(data["url.full"]).data ?? "").not.toMatch(/[?#]/);
          const again = { ...data };
          stripRequestAttributes(again);
          expect(again).toEqual(data);
        },
      ),
    );
  });
});

describe("sanitizeClientAttribute", () => {
  it.each([
    ["claude-code", "claude-code"],
    ["Claude Desktop", "Claude Desktop"],
    ["mcp-remote", "mcp-remote"],
    ["io.modelcontextprotocol.inspector", "io.modelcontextprotocol.inspector"],
    ["com.example.client", "com.example.client"],
    ["1.2.3-beta.4", "1.2.3-beta.4"],
    ["  cursor-vscode  ", "cursor-vscode"],
    ["@scope/pkg", "@scope/pkg"],
    ["org/client", "org/client"],
  ])("passes through the software identifier %j", (value, expected) => {
    expect(sanitizeClientAttribute(value)).toBe(expected);
  });

  it.each([
    ["ada@example.com"],
    ["client (ada.lovelace@corp.example.com)"],
    ["https://corp.example.com/mcp"],
    ["file:///Users/ada/src/client"],
    ["/Users/ada/src/client"],
    ["~/src/client"],
    ["client C:\\Users\\Ada\\app"],
    ["3f2504e0-4f89-11d3-9a0c-0305e82c3301"],
    ["session-9f86d081884c7d65"],
    ["0.0.0-dev+/Users/ada/src"],
    ["ada-laptop.internal"],
    ["runner.corp.example.com"],
    ["client on ada-laptop.local now"],
  ])("redacts the identity shape in %j", (value) => {
    expect(sanitizeClientAttribute(value)).toBe("[redacted]");
  });

  it("drops an empty or whitespace-only value", () => {
    expect(sanitizeClientAttribute("")).toBeUndefined();
    expect(sanitizeClientAttribute("   ")).toBeUndefined();
  });

  it("truncates rather than redacts a long but clean name", () => {
    const value = "a".repeat(100);
    expect(sanitizeClientAttribute(value)).toBe("a".repeat(64));
  });

  // Regression (044e330): truncation can end a value on an identity shape the full value did
  // not have, such as a 16-hex session id once letters after it are cut off.
  it("returns at most 64 characters, and the same value when applied to its own output", async () => {
    const identityParts = fc.oneof(
      fc.string(),
      fc.emailAddress(),
      fc
        .string({
          unit: fc.constantFrom(..."0123456789abcdef".split("")),
          minLength: 16,
          maxLength: 20,
        })
        .map((hex) => `-${hex}1`),
      fc.constantFrom(".com", ".internal", "/Users/ada", " ", "-", "@"),
    );
    await fc.assert(
      // A clean lead of 30-63 characters puts the 64-character cut inside the shaped tail.
      fc.property(
        fc.string({ unit: fc.constantFrom(..."abcxyz".split("")), minLength: 30, maxLength: 63 }),
        fc.array(identityParts, { maxLength: 8 }),
        (lead, parts) => {
          const value = lead + parts.join("");
          const once = sanitizeClientAttribute(value);
          if (once === undefined) return;
          expect(once.length).toBeLessThanOrEqual(64);
          expect(sanitizeClientAttribute(once)).toBe(once);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("never stores an email address it was given, wherever it sits", async () => {
    await fc.assert(
      fc.property(fc.string(), fc.emailAddress(), fc.string(), (before, email, after) => {
        expect(sanitizeClientAttribute(`${before}${email} ${after}`) ?? "").not.toContain(email);
      }),
    );
  });
});

describe("stripRequestAttributes (client identifiers)", () => {
  it("sanitizes the client attributes the SDK writes from a legacy handshake", () => {
    const data: SentryAttributes = {
      "mcp.client.name": "ada@example.com",
      "mcp.client.version": "0.0.0-dev+/Users/ada/src",
      "mcp.tool.name": "get_breakdown",
    };

    stripRequestAttributes(data);

    expect(data).toEqual({
      "mcp.client.name": "[redacted]",
      "mcp.client.version": "[redacted]",
      "mcp.tool.name": "get_breakdown",
    });
  });
});

describe("anonymizeSpanWithoutIdentity", () => {
  // Regression (28c4150): a service token's segment span has user.username and no user.email.
  it("drops user.* from a segment span exactly when it has no email or username", async () => {
    await fc.assert(
      fc.property(identityField, identityField, fc.boolean(), (email, username, isSegment) => {
        const user = {
          "user.ip_address": "2a06:98c0::1",
          ...(email !== undefined && { "user.email": email }),
          ...(username !== undefined && { "user.username": username }),
        };
        const span = {
          is_segment: isSegment,
          attributes: { "sentry.op": "http.server", "http.request.header.cookie": "id=1", ...user },
        };

        anonymizeSpanWithoutIdentity(span);

        const anonymous = isSegment && !email && !username;
        expect(span.attributes).toEqual({ "sentry.op": "http.server", ...(!anonymous && user) });
      }),
    );
  });
});
