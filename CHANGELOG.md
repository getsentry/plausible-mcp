# Changelog

## 0.14.1

### Documentation 📚

- Point clients that can't send headers to Plausible's official MCP server by @sergical in [#102](https://github.com/getsentry/plausible-mcp/pull/102)

### Internal Changes 🔧

- (deps) Bump the minor-and-patch group across 1 directory with 14 updates by @dependabot in [#101](https://github.com/getsentry/plausible-mcp/pull/101)

## 0.14.0

### New Features ✨

- Discover sites and goals, compare traffic changes, and query revenue and AI referrals by @sergical in [#99](https://github.com/getsentry/plausible-mcp/pull/99)

## 0.13.0

### Bug Fixes 🐛

- (tools) Make conversion rates and period comparisons unambiguous for agents by @sergical and @claude in [#93](https://github.com/getsentry/plausible-mcp/pull/93)

### Internal Changes 🔧

- Add Oxlint with type-aware and anti-slop rules, and oxfmt by @sergical and @claude in [#96](https://github.com/getsentry/plausible-mcp/pull/96)
- Rebuild the test suite and fix two bugs it found by @sergical and @claude in [#94](https://github.com/getsentry/plausible-mcp/pull/94)

## 0.12.2

### Bug Fixes 🐛

- (tools) Reject unknown arguments and record the error code on tool spans by @sergical and @claude in [#91](https://github.com/getsentry/plausible-mcp/pull/91)

### Internal Changes 🔧

- (deps) Bump the minor-and-patch group across 1 directory with 8 updates by @dependabot in [#87](https://github.com/getsentry/plausible-mcp/pull/87)
- (evals) Evaluate tool choice with the real server instructions by @sergical and @claude in [#89](https://github.com/getsentry/plausible-mcp/pull/89)

## 0.12.1

### Bug Fixes 🐛

- (ui) Make MCP Apps results readable on dark hosts by @sergical and @claude in [#90](https://github.com/getsentry/plausible-mcp/pull/90)

## 0.12.0

### New Features ✨

- (feedback) Structure send_feedback like sentry-mcp's agent feedback by @sergical and @claude in [#86](https://github.com/getsentry/plausible-mcp/pull/86)
- (ui) Add interactive Plausible results and a public installation page by @sergical and @claude in [#88](https://github.com/getsentry/plausible-mcp/pull/88)

## 0.11.3

### Bug Fixes 🐛

- (deploy) Pass the Sentry project when creating the release by @sergical and @claude in [#81](https://github.com/getsentry/plausible-mcp/pull/81)

## 0.11.2

### Internal Changes 🔧

- Deploy the Worker when a release is published by @sergical and @claude in [#79](https://github.com/getsentry/plausible-mcp/pull/79)
- Limit the Release workflow's token to read access by @sergical and @claude in [#80](https://github.com/getsentry/plausible-mcp/pull/80)

## 0.11.1

### Bug Fixes 🐛

- (tools) Add goal to get_breakdown and name the compare_periods baseline by @sergical and @claude in [#78](https://github.com/getsentry/plausible-mcp/pull/78)

### Internal Changes 🔧

- (deps) Bump the minor-and-patch group with 7 updates by @dependabot in [#73](https://github.com/getsentry/plausible-mcp/pull/73)
- (deps-dev) Bump vite from 7.3.7 to 8.3.5 by @dependabot in [#74](https://github.com/getsentry/plausible-mcp/pull/74)

## 0.11.0

### New Features ✨

- (errors) Point failed queries at send_feedback by @sergical and @claude in [#76](https://github.com/getsentry/plausible-mcp/pull/76)

### Bug Fixes 🐛

- (deps) Pin vite to 7.3.7 for dev-server advisories by @sergical and @claude in [#71](https://github.com/getsentry/plausible-mcp/pull/71)
- (errors) Classify Plausible 402 as an account access error by @sergical and @claude in [#75](https://github.com/getsentry/plausible-mcp/pull/75)
- (telemetry) Report createMcpHandler errors from the Worker by @sergical and @claude in [#72](https://github.com/getsentry/plausible-mcp/pull/72)

### Documentation 📚

- (readme) Add setup snippets for each MCP client by @sergical and @claude in [#77](https://github.com/getsentry/plausible-mcp/pull/77)

## 0.10.0

### New Features ✨

- Structured tool errors, breakdown paging, and inline query rules by @sergical and @claude in [#66](https://github.com/getsentry/plausible-mcp/pull/66)

### Bug Fixes 🐛

- Support hour ranges, datetime windows, and hourly timeseries buckets by @sergical and @claude in [#69](https://github.com/getsentry/plausible-mcp/pull/69)
- Correct get_breakdown default metrics and Plausible metric/dimension rules in server instructions by @sergical and @claude in [#65](https://github.com/getsentry/plausible-mcp/pull/65)
- Sample stream, listing, and GET probe spans at the heartbeat rate by @sergical and @claude in [#67](https://github.com/getsentry/plausible-mcp/pull/67)

### Internal Changes 🔧

#### Deps

- Bump the minor-and-patch group across 1 directory with 11 updates by @claude with @dependabot in [#68](https://github.com/getsentry/plausible-mcp/pull/68)
- Bump actions/create-github-app-token from 3.2.0 to 3.3.0 by @dependabot in [#63](https://github.com/getsentry/plausible-mcp/pull/63)
- Bump actions/checkout from 4 to 7 by @dependabot in [#55](https://github.com/getsentry/plausible-mcp/pull/55)
- Bump actions/setup-node from 4 to 7 by @dependabot in [#56](https://github.com/getsentry/plausible-mcp/pull/56)

#### Other

- (node) Bump CI Node version to 22 by @geoffg-sentry with @sentry-junior in [#70](https://github.com/getsentry/plausible-mcp/pull/70)

## 0.9.0

### New Features ✨

- Migrate to Sentry span streaming and sample noise at request start by @sergical in [#60](https://github.com/getsentry/plausible-mcp/pull/60)

### Bug Fixes 🐛

- Drop the raw SyntaxError the MCP 2.1 transport reports for malformed bodies by @sergical in [#58](https://github.com/getsentry/plausible-mcp/pull/58)

### Internal Changes 🔧

#### Deps

- Bump actions/create-github-app-token from 1.11.0 to 3.2.0 by @dependabot in [#57](https://github.com/getsentry/plausible-mcp/pull/57)
- Bump pnpm/action-setup from 4 to 6 by @dependabot in [#54](https://github.com/getsentry/plausible-mcp/pull/54)

## 0.8.2

### Internal Changes 🔧

- Upgrade to Sentry SDK v11, vitest 5, and drop scanner sub-path spans by @sergical in [#53](https://github.com/getsentry/plausible-mcp/pull/53)

## 0.8.1

### Documentation 📚

- Explain empty-string entry and exit page rows in server instructions by @sergical in [#51](https://github.com/getsentry/plausible-mcp/pull/51)

## 0.8.0

### New Features ✨

- Allow Access service tokens on /internal via explicit allowlist by @sergical in [#50](https://github.com/getsentry/plausible-mcp/pull/50)

### Internal Changes 🔧

- (deploy) Move hosting to the Sentry Internal Cloudflare account by @sergical in [ea62a787](https://github.com/getsentry/plausible-mcp/commit/ea62a7872ec8a45384622b56ea528e7408a61171)

## 0.7.2

### Bug Fixes 🐛

- (telemetry) Stop sending caller request data to Sentry by @sergical in [#40](https://github.com/getsentry/plausible-mcp/pull/40)
- Return Plausible's error message and bound untrusted strings by @sergical in [#41](https://github.com/getsentry/plausible-mcp/pull/41)

### Documentation 📚

- Correct stale claims in CONTRIBUTING, README and TELEMETRY by @sergical in [#39](https://github.com/getsentry/plausible-mcp/pull/39)
- Trim AGENTS.md to what an agent cannot infer by @sergical in [#38](https://github.com/getsentry/plausible-mcp/pull/38)

## 0.7.1

### New Features ✨

- Filter by built-in dimensions via property_filters by @sergical in [#37](https://github.com/getsentry/plausible-mcp/pull/37)

### Other

- Run LLM evals through OpenRouter instead of the Anthropic API by @sergical in [a2c416f9](https://github.com/getsentry/plausible-mcp/commit/a2c416f9fb607482396d79a6cc73da8dd88e6d9c)

## 0.7.0

### New Features ✨

- (mcp) Serve protocol 2026-07-28 with SDK v2 by @sergical in [#36](https://github.com/getsentry/plausible-mcp/pull/36)

### Bug Fixes 🐛

- (telemetry) Cut MCP handshake span noise by @sergical in [#35](https://github.com/getsentry/plausible-mcp/pull/35)

### Other

- Support querying custom event properties by @chrmod in [#34](https://github.com/getsentry/plausible-mcp/pull/34)

## 0.6.0

### New Features ✨

- (mcp) Add send_feedback tool wired to Sentry User Feedback by @sergical in [#32](https://github.com/getsentry/plausible-mcp/pull/32)

### Internal Changes 🔧

- (deps) Resolve all 7 dependabot alerts and refresh direct deps by @sergical in [#33](https://github.com/getsentry/plausible-mcp/pull/33)

## 0.5.4

### Bug Fixes 🐛

- (sentry) Gate DSN to our deployment and drop expected MCP transport noise by @sergical in [#31](https://github.com/getsentry/plausible-mcp/pull/31)

## 0.5.3

### Bug Fixes 🐛

- (telemetry) Sample MCP heartbeat traces consistently by @sergical in [#28](https://github.com/getsentry/plausible-mcp/pull/28)

## 0.5.2

### Bug Fixes 🐛

- (mcp) Preserve expected tool errors without Sentry issue noise by @sergical in [#27](https://github.com/getsentry/plausible-mcp/pull/27)

## 0.5.1

### New Features ✨

- (worker) Cut Sentry span noise with metrics and bounded client family by @sergical in [#26](https://github.com/getsentry/plausible-mcp/pull/26)

## 0.5.0

### New Features ✨

- MCP instructions, structured tool output, geo-name dimensions, and BYOK privacy guardrails by @sergical in [#25](https://github.com/getsentry/plausible-mcp/pull/25)

## 0.4.0

- Fix stale MCP serverInfo version (0.2.0) and keep it synced on release by @sergical in [#23](https://github.com/getsentry/plausible-mcp/pull/23)
- Add pnpm inspect / inspect:cli for one-command local MCP testing by @sergical in [#22](https://github.com/getsentry/plausible-mcp/pull/22)
- Upgrade to TypeScript 7 and @types/node 26 by @sergical in [#19](https://github.com/getsentry/plausible-mcp/pull/19)
- Upgrade @anthropic-ai/sdk to 0.110 and drop the now-dead form-data override by @sergical in [#18](https://github.com/getsentry/plausible-mcp/pull/18)
- Upgrade dev tooling: vitest 4, @sentry/cli 3, @cloudflare/workers-types 5 by @sergical in [#17](https://github.com/getsentry/plausible-mcp/pull/17)
- Upgrade core runtime: MCP SDK 1.29, zod 4, agents 0.17 by @sergical in [#16](https://github.com/getsentry/plausible-mcp/pull/16)
- Document the two-app Cloudflare Access setup and fix the claude mcp add arg order by @sergical in [#20](https://github.com/getsentry/plausible-mcp/pull/20)
- Bump @sentry/cloudflare to 10.64 and tsx to 4.23 by @sergical in [#15](https://github.com/getsentry/plausible-mcp/pull/15)

## 0.3.1

- Adopt AGENTS.md (CLAUDE.md symlink) and document the craft release process by @sergical in [#14](https://github.com/getsentry/plausible-mcp/pull/14)
- Force form-data >=4.0.6 to fix high-severity CRLF injection (GHSA-hmw2-7cc7-3qxx) by @sergical in [#13](https://github.com/getsentry/plausible-mcp/pull/13)

## 0.3.0

- Add the `/internal` MCP endpoint gated by **Cloudflare Access Managed OAuth**: Access runs the OAuth 2.1 handshake and the Worker verifies the `Cf-Access-Jwt-Assertion` header it injects, then queries a shared server-side Plausible API key. Replaces the earlier self-run OAuth server (no more vendored OAuth provider, `OAUTH_KV`, or cookie secret).
- Harden Access JWT verification: normalize a trailing slash on the team domain, reject tokens on/after `exp`, fail closed on a stale JWKS cache, and return the lowercased email for stable attribution.

## 0.2.0

- Cloudflare Worker deployment with the bring-your-own-key `/mcp` endpoint and Sentry instrumentation. (Pre-changelog; summarized retroactively.)

## 0.1.0

- Initial Plausible MCP server: `get_timeseries`, `get_breakdown`, `get_conversions`, `compare_periods` over the Plausible Stats API v2 (STDIO). (Pre-changelog.)
