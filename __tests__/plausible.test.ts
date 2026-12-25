import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fc from "fast-check";
import { PlausibleClient, PlausibleApiError, PlausibleUnreachableError } from "../src/plausible.js";
import { dateRangeSchema } from "../src/schemas.js";
import { z } from "zod";
import type { PlausibleQueryBody } from "../src/plausible.js";

const mockFetch = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", mockFetch);

function mockOk() {
  mockFetch.mockResolvedValueOnce(Response.json({ results: [], meta: {}, query: {} }));
}

const base = { site_id: "example.com", metrics: ["visitors"], date_range: "7d" };

function sentBody(): PlausibleQueryBody {
  // SAFETY: PlausibleClient sends JSON.stringify of a PlausibleQueryBody as the body.
  return JSON.parse(z.string().parse(mockFetch.mock.calls[0][1]?.body)) as PlausibleQueryBody;
}

describe("PlausibleClient", () => {
  let client: PlausibleClient;

  beforeEach(() => {
    mockFetch.mockReset();
    client = new PlausibleClient({ apiKey: "test-key", baseUrl: "https://plausible.io" });
  });

  it("sends every comma range the schema accepts as the Plausible v2 [start, end] tuple", async () => {
    const date = fc
      .date({ min: new Date("2000-01-01"), max: new Date("2099-12-31"), noInvalidDate: true })
      .map((d) => d.toISOString());
    const offset = fc.constantFrom("Z", "+02:00", "-05:30");
    const range = fc.oneof(
      fc.tuple(date, date).map(([a, b]) => `${a.slice(0, 10)},${b.slice(0, 10)}`),
      fc
        .tuple(date, date, offset)
        .map(([a, b, o]) => `${a.slice(0, 19)}${o},${b.slice(0, 19)}${o}`),
    );
    await fc.assert(
      fc.asyncProperty(range, async (dateRange) => {
        expect(dateRangeSchema.safeParse(dateRange).success).toBe(true);
        mockFetch.mockReset();
        mockOk();

        await client.query({ ...base, date_range: dateRange });

        const sent = z.tuple([z.string(), z.string()]).parse(sentBody().date_range);
        expect(sent.join(",")).toBe(dateRange);
      }),
    );
  });

  it("wraps a rejected fetch as PlausibleUnreachableError", async () => {
    const cause = new TypeError("fetch failed");
    mockFetch.mockRejectedValueOnce(cause);

    const error = await client.query(base).catch((e) => e);

    expect(error).toBeInstanceOf(PlausibleUnreachableError);
    expect(error).toHaveProperty("cause", cause);
  });

  // Regression (bab4cf7): Plausible's only hour shorthand is "24h".
  it("sends any Nh range as a rolling datetime window of N hours ending now", async () => {
    vi.useFakeTimers();
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 9999 }),
          fc.date({
            min: new Date("2020-01-01"),
            max: new Date("2030-01-01"),
            noInvalidDate: true,
          }),
          async (hours, now) => {
            vi.setSystemTime(now);
            mockFetch.mockReset();
            mockOk();

            await client.query({ ...base, date_range: `${hours}h` });

            const [start, end] = z.tuple([z.string(), z.string()]).parse(sentBody().date_range);
            expect(end).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
            expect(Date.parse(end)).toBe(Math.floor(now.getTime() / 1000) * 1000);
            expect(Date.parse(end) - Date.parse(start)).toBe(hours * 3_600_000);
          },
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [undefined, "https://plausible.io/api/v2/query"],
    ["https://analytics.mycompany.com/", "https://analytics.mycompany.com/api/v2/query"],
    ["http://localhost:8000", "http://localhost:8000/api/v2/query"],
  ])("sends base URL %s requests to %s", async (baseUrl, url) => {
    mockOk();

    await new PlausibleClient({ apiKey: "key", baseUrl }).query(base);

    expect(mockFetch).toHaveBeenCalledWith(url, expect.anything());
  });

  // The API key travels in the Authorization header, so it must not go over plain HTTP.
  it.each(["http://analytics.example.com", "ftp://plausible.io", "file:///etc/passwd"])(
    "refuses the base URL %s",
    (baseUrl) => {
      expect(() => new PlausibleClient({ apiKey: "key", baseUrl })).toThrow(/HTTPS/);
    },
  );

  describe("Retry-After", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-21T07:00:00Z"));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function retryAfterFor(header?: string) {
      const headers: HeadersInit = header === undefined ? {} : { "Retry-After": header };
      mockFetch.mockResolvedValueOnce(new Response("", { status: 429, headers }));
      const error: unknown = await client.query(base).catch((cause: unknown) => cause);
      if (!(error instanceof PlausibleApiError)) throw new Error("Expected a PlausibleApiError");
      return error.retryAfterSeconds;
    }

    it("reads delta-seconds and an HTTP-date for the same moment as the same wait", async () => {
      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 0, max: 7 * 86_400 }), async (seconds) => {
          const date = new Date(Date.now() + seconds * 1000).toUTCString();
          expect(await retryAfterFor(String(seconds))).toBe(seconds);
          expect(await retryAfterFor(date)).toBe(seconds);
        }),
      );
    });

    // Regression (0e41d9f, 5b2a082): Date.parse reads most of these as dates in 2001, which
    // told the caller to retry at once.
    it("gives no wait time for a value that is neither whole seconds nor an HTTP-date", async () => {
      const invalid = fc.oneof(
        fc.constantFrom("soon", "1.5", "-5", "5x", "1e3", "Monday 5", "January 1, 2001"),
        fc.constantFrom("Monkeys 1 Jan 2001", "2026-10-21T07:00:30Z", ""),
        fc.stringMatching(/^[a-z0-9 .-]{1,12}$/).filter((value) => !/^\d+$/.test(value.trim())),
      );
      await fc.assert(
        fc.asyncProperty(invalid, async (header) => {
          expect(await retryAfterFor(header)).toBeUndefined();
        }),
      );
      expect(await retryAfterFor()).toBeUndefined();
    });
  });
});

describe("PlausibleApiError", () => {
  // Regression (2c6cbaa): an upstream error can echo the request back.
  it("keeps a parsed detail off the exception surface but available to the caller", () => {
    const error = new PlausibleApiError(500, '{"error":"failed filter customer@example.com"}');

    expect(error.message).toBe("Plausible API error 500");
    expect(error.detail).toBe("failed filter customer@example.com");
    expect(Object.keys(error)).not.toContain("detail");
    expect(JSON.stringify(error)).not.toContain("customer@example.com");
  });
});
