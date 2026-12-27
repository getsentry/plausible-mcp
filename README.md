# plausible-mcp

MCP server for [Plausible Analytics](https://plausible.io) — query traffic, conversions, and compare time periods from any AI tool that supports [Model Context Protocol](https://modelcontextprotocol.io).

Built for teams that want to ask questions like:

- "Did our deploy on Tuesday affect traffic to /pricing?"
- "What's the signup conversion rate on /blog this month?"
- "How does this week's bounce rate compare to last week?"

> **Only need ad-hoc questions in claude.ai, ChatGPT or another client that can't send request headers?** Use [Plausible's official MCP server](https://plausible.io/docs/mcp) at `https://plausible.io/mcp`. It signs in with OAuth, needs no API key and works on every Plausible plan. It offers a raw Stats API query tool and a site list. Use this server for the ready-made comparison and conversion tools, charts in MCP Apps clients, and local STDIO.

## Tools

| Tool                | Description                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_timeseries`    | Traffic and conversion metrics over time (hourly/daily/weekly/monthly)                                                                                                                                                   |
| `get_breakdown`     | Break down by page, source, country, device, browser, OS, UTM params                                                                                                                                                     |
| `get_conversions`   | Goal conversion rates, optionally per-page                                                                                                                                                                               |
| `compare_periods`   | Side-by-side comparison of two date ranges with absolute and % deltas, measured from `period_a` (the baseline) to `period_b`. Leave out `period_a` to compare with the period of the same length right before `period_b` |
| `list_sites`        | List site domains and time zones accessible to the caller’s key. Available on STDIO and the public bring-your-own-key endpoint.                                                                                          |
| `get_site_metadata` | Find exact goal names or custom property keys, including configured goals with zero conversions.                                                                                                                         |
| `compare_breakdown` | Rank pageview gains or losses by page, or visit changes by source or channel. Both periods use the same filters.                                                                                                         |
| `query_stats`       | Send one advanced Stats v2 query for multiple dimensions, nested filters, explicit ordering or imports.                                                                                                                  |

All query tools are **read-only** and annotated with `readOnlyHint: true`.

Hosted deployments additionally expose `send_feedback`, which files feedback about the server itself (confusing errors, missing capabilities) into the maintainers' Sentry User Feedback inbox. It is only registered when the server runs with Sentry (`enableFeedbackTool`). On those deployments, a rejected query or an unexpected failure ends with a pointer to `send_feedback`, so the agent can report an error message that did not help it.

### AI referrals and advanced queries

Ask “Which assistants sent visits, and where did people land?” Clients that support MCP prompts can choose **AI referral traffic**. Text-only clients can call `get_breakdown` with metric `visits`, dimension `visit:source` or `visit:entry_page`, and a `property_filters` entry for `visit:channel` with value `AI Assistants`. Divide the whole channel’s visits by all visits in the same window for its share of traffic. Plausible filters known crawlers. Origin or CDN logs measure crawler requests. [Plausible’s AI attribution](https://plausible.io/track-ai-traffic)

For a combined report, `query_stats` accepts the native [Stats v2](https://plausible.io/docs/stats-api) JSON body. Read the public MCP resource `plausible://reference/stats-query` for the filter grammar. The input schema specifies the local limits. One call makes one authenticated read, defaults to 50 rows and accepts up to 1,000 per page. When `pagination.has_more` is true, advance the offset by the limit. Request `include.total_rows` for the overall count. This query ranks visits by assistant and landing page.

```json
{
  "site_id": "example.com",
  "date_range": "30d",
  "metrics": ["visits"],
  "dimensions": ["visit:source", "visit:entry_page"],
  "filters": [["is", "visit:channel", ["AI Assistants"]]],
  "order_by": [
    ["visits", "desc"],
    ["visit:source", "asc"],
    ["visit:entry_page", "asc"]
  ],
  "include": { "total_rows": true },
  "pagination": { "limit": 10 }
}
```

The public [Sites API](https://plausible.io/docs/sites-api) supports discovery with a Stats-enabled key on Plausible Cloud. Older self-hosted instances can use explicit site and goal names. On the shared-key internal endpoint, supply a known site for metadata. Goal and site listings return the next page in `meta.after`.

Revenue metrics preserve the amount, currency, and Plausible’s formatted values. Comparisons calculate monetary changes when both currencies match. Use the returned notes to explain missing revenue. For key or plan failures, `error.access_reason` distinguishes `key_or_site` from `plan_required`.

### Interactive results

MCP Apps clients show traffic as a line chart, breakdowns and conversions as bars, and period comparisons side by side. Select a metric or open **Data** to inspect the rows. For comparisons of explicit calendar ranges up to 366 days each, hosts that support app-initiated tool calls also offer **Daily trend**. Selecting it reads both ranges using the same site, metrics and filters and plots them by day of period. Select a day by clicking, tapping, or using the arrow keys. Ask the chart which pages changed, or type your own question if the host supports sharing selections. The question keeps the metric, both calendar dates, and any filters. If the host cannot send the message, the chart provides the question to paste into chat. Hosted feedback calls show a receipt with the feedback ID. Text-only clients receive the usual tool output.

To try all five views with sample data, follow the [local preview instructions](CONTRIBUTING.md#reviewing-mcp-apps-results).

## Quick Start

### Remote (Hosted)

A hosted instance is available at **`https://plausible-mcp.sentry.dev`**.

**With your own Plausible API key** (any user):

The `/mcp` endpoint authenticates with a [Plausible Stats API key](https://plausible.io/docs/stats-api), sent as `Authorization: Bearer <key>`. The client must send that header. Without it, the server returns 401. `/mcp` can't offer Plausible sign-in instead, because Plausible's OAuth tokens only work with [their own MCP server](https://plausible.io/docs/mcp) and the Stats API rejects them.

**Claude Code:**

```bash
claude mcp add --transport http plausible https://plausible-mcp.sentry.dev/mcp --header "Authorization: Bearer YOUR_PLAUSIBLE_API_KEY"
```

> Keep the URL **before** `--header`. `--header` is variadic, so if it comes last it swallows the URL and the CLI fails with `error: missing required argument 'commandOrUrl'`.

**Codex:**

```bash
codex mcp add plausible --url https://plausible-mcp.sentry.dev/mcp --bearer-token-env-var PLAUSIBLE_API_KEY
```

Codex reads the key from `PLAUSIBLE_API_KEY` when it starts, so export that variable in your shell profile, not only in the current shell.

**Cursor** (`~/.cursor/mcp.json`) and other clients that accept custom headers:

```json
{
  "mcpServers": {
    "plausible": {
      "url": "https://plausible-mcp.sentry.dev/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_PLAUSIBLE_API_KEY"
      }
    }
  }
}
```

**Claude** (claude.ai and Claude Desktop):

Add a custom connector under Customize → Connectors with:

- **MCP server URL:** `https://plausible-mcp.sentry.dev/mcp`
- **Authentication:** No sign-in
- **Request headers:** `authorization` with the value `Bearer YOUR_PLAUSIBLE_API_KEY`. Include `Bearer ` in the value, because Claude sends it exactly as entered.

> Request headers are in beta for a limited set of organizations. On Team and Enterprise plans, an Owner adds the connector and everyone in the organization queries with that one key. See [Claude's connector docs](https://claude.com/docs/connectors/custom/add-unlisted#authenticate-with-request-headers).

If the dialog has no **Request headers** section, Claude cannot send the key, so claude.ai cannot use `/mcp`. Use Plausible's official server instead: add it from the Claude directory, or as a custom connector with the URL `https://plausible.io/mcp` and Plausible sign-in ([setup](https://plausible.io/docs/mcp#connect-in-claude)). In Claude Desktop, bridge to the hosted server with [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) in `claude_desktop_config.json` instead, or run the server [locally](#local-stdio):

```json
{
  "mcpServers": {
    "plausible": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://plausible-mcp.sentry.dev/mcp",
        "--header",
        "Authorization:${PLAUSIBLE_AUTH}"
      ],
      "env": {
        "PLAUSIBLE_AUTH": "Bearer YOUR_PLAUSIBLE_API_KEY"
      }
    }
  }
}
```

> Keep `Authorization:${PLAUSIBLE_AUTH}` without spaces. Some clients do not escape spaces inside `args`, so the space goes in the environment variable instead.

**Sentry employees** (via OAuth 2.1 + Cloudflare Access):

The `/internal` endpoint is an OAuth 2.1 server — no API key needed. Add it as a remote/custom connector in any OAuth-capable MCP client (Cowork, Claude.ai connectors, Claude Desktop):

```
https://plausible-mcp.sentry.dev/internal
```

The client discovers the OAuth endpoints automatically, sends you through Sentry SSO (Cloudflare Access), and only `@sentry.io` identities are granted access. Queries run against a shared, server-side Plausible API key — you never handle a key.

> The **hosted** `/internal` at `plausible-mcp.sentry.dev` is Sentry-only and can't be used outside the org. To run `/internal` for a different organization, [self-host](#self-hosting-cloudflare-workers) and set `ALLOWED_EMAIL_DOMAIN` to your own domain. (The public `/mcp` bring-your-own-key endpoint has no such restriction.)

### Local (STDIO)

If you prefer to run it locally, build it with Node.js 22.13 or newer, which pnpm 11 needs. The built server runs on Node.js 20 or newer.

```bash
git clone https://github.com/getsentry/plausible-mcp.git
cd plausible-mcp
pnpm install
pnpm build
```

Add to Claude Code:

```bash
claude mcp add plausible -e PLAUSIBLE_API_KEY=your-key -- node /path/to/plausible-mcp/dist/index.js
```

Or Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "plausible": {
      "command": "node",
      "args": ["/path/to/plausible-mcp/dist/index.js"],
      "env": {
        "PLAUSIBLE_API_KEY": "your-key"
      }
    }
  }
}
```

### Self-Hosting (Cloudflare Workers)

The Worker serves the installation page at the root of `LANDING_HOSTNAME`. Set this to the same hostname that serves `/mcp`, such as `plausible-mcp.sentry.dev`. The embedded demo uses example data and needs no key.

Deploy your own instance:

```bash
git clone https://github.com/getsentry/plausible-mcp.git
cd plausible-mcp
pnpm install
```

`wrangler.toml` holds Sentry's own deployment, so edit it before you deploy:

- `account_id` and `routes`: use your Cloudflare account and hostname. To deploy to `workers.dev`, delete `routes`.
- `LANDING_HOSTNAME` and `MCP_ALLOWED_HOSTNAMES`: use your Worker's hostname. The MCP endpoints reject any other `Host`.
- `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ALLOWED_EMAIL_DOMAIN` and `ALLOWED_SERVICE_TOKEN_IDS`: set them for [`/internal`](#setting-up-the-internal-endpoint-cloudflare-access-managed-oauth), or delete them if you only need `/mcp`.

```bash
npx wrangler deploy
```

The worker exposes two endpoints:

- **`/mcp`** — bring-your-own-key. Each user passes their own Plausible API key via the `Authorization: Bearer` header. No shared secrets needed on the server. Works with any header-capable MCP client (Claude Code, Cursor, MCP Inspector).
- **`/internal`** — Access-protected MCP endpoint for managed connectors (Cowork, Claude.ai). A Cloudflare Access application with **Managed OAuth** fronts the **whole Worker hostname** (see the constraint below): Access runs the OAuth 2.1 handshake with the client and forwards each request to the Worker with a `Cf-Access-Jwt-Assertion` header. The Worker verifies that header and queries a shared, server-side Plausible API key. Access is gated to the email domain(s) in `ALLOWED_EMAIL_DOMAIN` (defaults to `sentry.io`) — **not** tied to Sentry when you self-host; set it to your own domain.

Because the Managed OAuth application must cover the **bare hostname with no path** (Cloudflare rejects a path when OAuth is enabled — `domain can not have a path if oauth is configured`), it also gates `/mcp`. To keep the bring-your-own-key `/mcp` endpoint public you add a **second, more-specific Access application scoped to the `/mcp` path with a `Bypass` policy**. Cloudflare matches the most specific hostname+path first, so `/mcp` requests bypass Access entirely while the Managed OAuth application protects the other paths except for explicit public overrides. Both apps live on one hostname; no separate subdomain is required.

> **Beta / client requirement.** Cloudflare Access [Managed OAuth](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/) is in Beta and **requires an MCP client that supports [RFC 8707](https://datatracker.ietf.org/doc/html/rfc8707)** (resource indicators). Confirm your connector supports it before relying on this path.

#### Setting up the `/internal` endpoint (Cloudflare Access Managed OAuth)

The Worker runs **no OAuth server** — Cloudflare Access is the authorization server. There is no `OAUTH_KV`, no cookie key, and no OAuth client id/secret. You create **two** Access applications on the same hostname.

1. **Create the Managed OAuth application over the bare hostname** (Zero Trust → **Access** → Applications): a [self-hosted app](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) or [MCP server application](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/secure-mcp-servers/) whose domain is `plausible-mcp.sentry.dev` **with no path**.
   - ⚠️ **Do not scope it to `/internal`.** Once Managed OAuth is enabled, Cloudflare rejects any path with `access.api.error.invalid_request: domain can not have a path if oauth is configured`. The app must be the whole host; the Worker enforces the `/internal` route itself.
   - Add an Access **policy** (Action `Allow`) restricting to your email domain (e.g. `@acme.com`) and identity provider.
   - **Enable Managed OAuth** (Advanced settings → **Managed OAuth**) and set **Allowed redirect URIs** to your connector's actual callback — for Claude/Cowork that is `https://claude.ai/api/mcp/auth_callback`. Public HTTPS callbacks **must** be listed or Dynamic Client Registration fails with `invalid_client_metadata: redirect_uri is not allowed by the account configuration`; loopback (`http://localhost:*`) callbacks are allowed by default.
   - Copy the application's **AUD tag** → this becomes `CF_ACCESS_AUD`.
   - To publish the landing page, add `{"path_pattern":"/","behavior":"public"}` to the existing hostname destination’s `overrides` after deploying the Worker. Keep its other settings. Cloudflare matches this override to the root only. `/internal` and OAuth discovery retain their existing configuration. See [Access application destinations](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/update/).
   - Verify from a signed-out client: `GET /` returns the landing HTML, `GET /internal` returns the OAuth challenge, and `GET /mcp` without a key returns the Plausible bearer challenge.
2. **Carve `/mcp` back out with a second, path-scoped Bypass application.** Because step 1 covers the whole host, `/mcp` (bring-your-own-key) is now gated too. Create another self-hosted app, domain `plausible-mcp.sentry.dev` **path `mcp`**, with **Managed OAuth OFF**, and a policy whose **Action is `Bypass`** with the selector **`Everyone`**.
   - `Bypass` ≠ `Allow`: an `Allow` policy still forces an interactive login (the client gets an HTML `302` to the login page and fails with `Unexpected content type: text/html`). Only `Bypass` lets the request through with no authentication, so the Worker's own Bearer-key check applies.
3. **Set the worker secrets**:
   ```bash
   npx wrangler secret put PLAUSIBLE_API_KEY          # shared key for /internal queries
   npx wrangler secret put SENTRY_DSN                 # optional — the Worker's own telemetry
   ```
   `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are **not** secrets — a public JWKS URL and an application identifier — so they go in `[vars]` in step 4.
4. **Set the `[vars]` in `wrangler.toml`**:
   - `CF_ACCESS_TEAM_DOMAIN` — `https://<team>.cloudflareaccess.com`, no trailing slash. Verifies the `Cf-Access-Jwt-Assertion` JWKS and issuer.
   - `CF_ACCESS_AUD` — the AUD tag you copied in step 1.
   - `ALLOWED_EMAIL_DOMAIN` — the email domain(s) allowed to sign in, comma-separated, `@` optional (default `sentry.io`). Enforced in code **in addition to** the Access policy in step 1, so set it to your own domain — otherwise every login is rejected.
   - `ALLOWED_SERVICE_TOKEN_IDS` — optional Access service-token client IDs allowed on `/internal`, comma-separated. A service token has no email, so each one must be listed. Remove Sentry's entry.
   - `MCP_ALLOWED_HOSTNAMES` — comma-separated hostnames accepted by the MCP endpoints. Replace `plausible-mcp.sentry.dev` with your worker's hostname; keep the localhost entries if you use `wrangler dev`.
   - `MCP_ALLOWED_ORIGIN_HOSTNAMES` — comma-separated browser Origin hostnames allowed to call `/internal`. Non-browser clients do not send an `Origin` header.
5. **Deploy** (`npx wrangler deploy`), then point an RFC 8707-capable MCP client at `https://<your-worker-host>/internal`.

**Troubleshooting.** All of these are Cloudflare Access configuration, not the Worker — a request only reaches the Worker (and its Sentry spans) once Access forwards it:

| Symptom (in the connector)                          | Cause                                                       | Fix                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `Couldn't register … / add an OAuth Client ID`      | Connector callback isn't in **Allowed redirect URIs**       | Add the exact callback (step 1); read the rejected `redirect_uri` from Zero Trust → Logs → Access |
| `domain can not have a path if oauth is configured` | Managed OAuth app scoped to a path                          | Rescope app 1 to the bare host (step 1)                                                           |
| `/mcp`: `Unexpected content type: text/html`        | `/mcp` app policy is `Allow`, not `Bypass`                  | Set the app-2 policy Action to `Bypass` (step 2)                                                  |
| `/mcp`: OAuth `401 invalid_token`                   | No `/mcp` bypass app; the whole-host OAuth app is gating it | Create app 2 (step 2)                                                                             |

## Configuration

| Environment Variable           | Required                        | Default                | Description                                                                                                                                                                      |
| ------------------------------ | ------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLAUSIBLE_API_KEY`            | Yes (STDIO; Worker `/internal`) | —                      | Your Plausible API key ([get one here](https://plausible.io/docs/stats-api)). On the Worker this is the shared key for `/internal`; `/mcp` takes each user's own key via Bearer. |
| `PLAUSIBLE_BASE_URL`           | No                              | `https://plausible.io` | URL of your Plausible instance (for self-hosted)                                                                                                                                 |
| `PLAUSIBLE_DEFAULT_SITE_ID`    | No                              | —                      | Default site domain so you don't have to pass `site_id` every call                                                                                                               |
| `CF_ACCESS_TEAM_DOMAIN`        | Yes (Worker `/internal`)        | —                      | `https://<team>.cloudflareaccess.com` — verifies the `Cf-Access-Jwt-Assertion` JWKS + issuer. No trailing slash.                                                                 |
| `CF_ACCESS_AUD`                | Yes (Worker `/internal`)        | —                      | The Access application's Application Audience (AUD) tag — checked against the assertion's `aud`.                                                                                 |
| `SENTRY_DSN`                   | No (Worker)                     | —                      | Sentry DSN for the Worker's own telemetry (`wrangler secret put SENTRY_DSN`). Unset disables Sentry — use your own DSN if you want telemetry on a self-hosted deployment.        |
| `ALLOWED_EMAIL_DOMAIN`         | No (Worker `/internal`)         | `sentry.io`            | Comma-separated email domain(s) allowed to sign in to `/internal`. Set to your own domain when self-hosting.                                                                     |
| `ALLOWED_SERVICE_TOKEN_IDS`    | No (Worker `/internal`)         | —                      | Comma-separated Access service-token client IDs allowed on `/internal`. Unset rejects every service token.                                                                       |
| `LANDING_HOSTNAME`             | No (Worker)                     | —                      | Hostname whose root serves the installation page. Unset, the root answers 404.                                                                                                   |
| `MCP_ALLOWED_HOSTNAMES`        | Yes (Worker)                    | —                      | Comma-separated hostname allowlist used to validate MCP `Host` headers.                                                                                                          |
| `MCP_ALLOWED_ORIGIN_HOSTNAMES` | No (Worker `/internal`)         | —                      | Comma-separated browser Origin hostnames allowed to call `/internal`. A present Origin is rejected when the list is empty.                                                       |

On the Worker, the `/mcp` endpoint needs no server-side key — each user passes their own via `Authorization: Bearer`. The `/internal` endpoint is fronted by Cloudflare Access Managed OAuth and uses a shared server-side `PLAUSIBLE_API_KEY` secret (see [self-hosting](#setting-up-the-internal-endpoint-cloudflare-access-managed-oauth)).

## Plausible API

This server wraps the [Plausible Stats API v2](https://plausible.io/docs/stats-api) (`POST /api/v2/query`). It works with both [Plausible Cloud](https://plausible.io) and [self-hosted](https://plausible.io/docs/self-hosting) instances.

### Supported Metrics

`visitors`, `visits`, `pageviews`, `views_per_visit`, `bounce_rate`, `visit_duration`, `events`, `scroll_depth`, `percentage`, `conversion_rate`, `group_conversion_rate`, `average_revenue`, `total_revenue`, `time_on_page`

### Supported Dimensions

`event:page`, `event:goal`, `event:hostname`, `visit:entry_page`, `visit:exit_page`, `visit:source`, `visit:referrer`, `visit:channel`, `visit:utm_medium`, `visit:utm_source`, `visit:utm_campaign`, `visit:utm_content`, `visit:utm_term`, `visit:device`, `visit:browser`, `visit:browser_version`, `visit:os`, `visit:os_version`, `visit:country`, `visit:region`, `visit:city`, `visit:country_name`, `visit:region_name`, `visit:city_name`

The `*_name` geography dimensions return human-readable names (e.g. "Canada"); the plain `visit:country`/`region`/`city` return ISO/Geoname codes.

### Filtering

Every query tool except `query_stats`, which takes native Stats API filters, accepts `property_filters`, which — despite the name — filters by built-in dimensions as well as custom event properties. Each entry is `{ "property", "operator", "values" }`:

- `property` — a built-in dimension (e.g. `visit:channel`, `visit:source`, `event:page`) or a custom property as its bare name (`"plan"` targets `event:props:plan`).
- `operator` — `is`, `is_not`, `contains`, `contains_not` (default `is`). `event:goal` supports only `is` and `contains`.
- Multiple entries combine with AND, as do the `page`/`goal` shortcut parameters. Targeting `event:page`/`event:goal` from both a shortcut and `property_filters` in the same call is rejected — use one or the other.

For example, top pages for organic search traffic: `get_breakdown` with `dimension: "event:page"` and `property_filters: [{ "property": "visit:channel", "values": ["Organic Search"] }]`.

### Custom Properties

Sites send their own [custom event properties](https://plausible.io/docs/custom-props/introduction), addressed as `event:props:<name>`. These are site-specific, so there's no fixed list.

- **Break down by** a custom property: pass `get_breakdown` a `dimension` of `event:props:<name>` (e.g. `event:props:plan`).
- **Filter by** a custom property via `property_filters` with the bare name, e.g. `[{ "property": "plan", "operator": "is", "values": ["pro"] }]`.

## Development

```bash
pnpm install
pnpm build         # TypeScript compilation
pnpm test          # Run unit + integration tests
pnpm test:watch    # Watch mode
pnpm check         # What CI runs: format:check, lint, typecheck, build and test
```

### Testing with MCP Inspector

```bash
pnpm build
PLAUSIBLE_API_KEY=your-key npx @modelcontextprotocol/inspector node dist/index.js
```

### LLM Evals

Verifies the model picks the right tool for natural language analytics questions. Runs through
OpenRouter, so any tool-calling model works — the default is `anthropic/claude-sonnet-5`:

```bash
OPENROUTER_API_KEY=sk-or-... pnpm eval
OPENROUTER_MODEL=openai/gpt-5 OPENROUTER_API_KEY=sk-or-... pnpm eval  # try another model
```

## Architecture

```
src/
├── index.ts              # STDIO entry point (local use)
├── worker.ts             # Cloudflare Worker entry point (remote)
├── env.ts                # Worker environment bindings
├── cf-access.ts          # Verifies the Cloudflare Access assertion on /internal
├── server.ts             # Creates McpServer, registers all tools
├── plausible.ts          # PlausibleClient — standalone API client
├── schemas.ts            # Shared Zod schemas and filter helpers
├── stats-query.json      # Plausible's query schema, served as the query_stats reference
├── json.ts               # Types for parsed JSON values
├── errors.ts             # UserFacingError and tool-error reporting
├── sentry-sdk.ts         # The Sentry SDK the Worker installs; STDIO never loads it
├── telemetry.ts          # Pure classifiers — route, MCP request kind, client family
├── mcp-telemetry.ts      # Records MCP client info onto the active span
├── redaction.ts          # Strips PII from Sentry events on the BYOK path
├── landing.ts            # Installation page the Worker serves at its root
├── tools/                # One file per tool or tool group
└── ui/                   # MCP Apps view for interactive results
```

`PlausibleClient` has zero MCP dependency and can be used standalone.

### Observability & data collection

The Worker reports to Sentry with an endpoint-dependent privacy posture:

- **`/mcp` (bring-your-own-key)** — fully anonymous. Tool inputs and outputs are **not** recorded (that data belongs to the caller and their own key), no identity is attached, and the ingest-inferred client IP is stripped (`src/redaction.ts`). Only operational telemetry remains: tool names, span timings, and failures.
- **`/internal` (SSO-gated)** — attributed. Requests carry the authenticated `@sentry.io` email (`Sentry.setUser`), and tool inputs/outputs **are** recorded (`recordToolIO`) for attribution and abuse-tracing on the shared server-side key.

`Authorization` / `Cookie` / `Cf-Access-Jwt-Assertion` headers are stripped from spans on both paths. As a belt-and-suspenders backstop, enable **Prevent Storing of IP Addresses** in the Sentry project's Security & Privacy settings.

## License

MIT — see [LICENSE](LICENSE).
