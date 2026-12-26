// Its own file: a Sentry client that an earlier test initialized stays current for the rest
// of a file, and a request without a DSN would report through it.
import { expect, it, vi } from "vitest";
import type { Env } from "../src/env.js";
import { executionContext, instrumentedFetch, mcpPost, WORKER_ENV } from "./worker-fixtures.js";

// Regression (ea7490d): forks of this public repo once reported into our Sentry project.
it("sends nothing to Sentry when no DSN is configured, even for a captured failure", async () => {
  const sent: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    sent.push(new Request(input, init).url);
    return Promise.resolve(new Response(null, { status: 200 }));
  });
  const { ctx, drain } = executionContext();
  // An HTTP Plausible base URL makes server creation throw, which is reported when Sentry runs.
  const env = { ...WORKER_ENV, PLAUSIBLE_BASE_URL: "http://plausible.example" } satisfies Env;

  const response = await instrumentedFetch(
    env,
    ctx,
  )(mcpPost("/mcp", { Authorization: "Bearer key-aaaa-1111" }));
  await drain();

  expect(response.status).toBe(500);
  expect(sent).toEqual([]);
});
