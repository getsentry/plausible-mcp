MCP server wrapping the Plausible Stats API v2. Two entry points — STDIO (`src/index.ts`) and a Cloudflare Worker (`src/worker.ts`) — so a change to shared code usually needs both checked.

Run `pnpm check` before calling a change green; CI runs the same script. CI also rejects a PR that edits `CHANGELOG.md` or the `package.json` version (craft owns both), and any committed Sentry DSN.

## Reference

- **Sentry, spans, metrics, or anything user-identifying** — `TELEMETRY.md`, which owns the privacy posture: `/mcp` anonymous, `/internal` attributed.
- **Deploying, or the Worker's auth and endpoints** — README "Self-Hosting".
- **Writing or changing a test** — CONTRIBUTING.md "Writing tests".
