# Contributing to plausible-mcp

Thanks for your interest in contributing!

## Development Setup

```bash
git clone https://github.com/getsentry/plausible-mcp.git
cd plausible-mcp
pnpm install
```

## Running Tests

```bash
pnpm test          # All tests
pnpm test:watch    # Watch mode
pnpm test:coverage # With coverage report
```

## Linting and Formatting

```bash
pnpm lint          # Oxlint, with type-aware rules and the anti-slop plugin
pnpm format        # Format with oxfmt
pnpm check         # What CI runs: format:check, lint, typecheck, build and test
```

`pnpm lint` runs [Oxlint](https://oxc.rs/docs/guide/usage/linter) with type-aware rules (through `oxlint-tsgolint`), the complexity limits in `.oxlintrc.json`, and the [anti-slop](https://github.com/dmmulroy/anti-slop) rules vendored in `tools/oxlint/anti-slop/`. A finding is a unit to split or a value to parse at its boundary, not a threshold to raise or a rule to turn off. A type assertion needs a `SAFETY:` comment that states the invariant it relies on.

oxfmt formats like Prettier, at width 100. The commit that first formatted the repository is listed in `.git-blame-ignore-revs`; run `git config blame.ignoreRevsFile .git-blame-ignore-revs` to skip it locally. GitHub skips it already.

## Writing tests

A test earns its place when it fails for a bug a user would notice and passes for every refactor that keeps the behavior.

- **Test at the edges.** Drive a tool through `connect()` in `__tests__/harness.ts`: a real MCP client, a real server, and only the request to Plausible stubbed. Assert the request Plausible receives and the result the client receives. Test the Worker through its `fetch` handler, and Sentry through `captureSentry()`, which keeps the envelopes a real client would send.
- **State the rule, not an example.** When a claim holds for all input (a mapping, a round-trip, a bound, a page walk), write it as a [fast-check](https://fast-check.dev) property. Keep a hand-picked example for a boundary or a past bug.
- **Name the bug a regression test guards.** Put the fix commit in a comment above it, and check that the test fails with the fix reverted.
- **Test once.** Behavior that every query tool shares goes in `__tests__/tools/query-tools.test.ts`. Before you add a test, search for one that already covers the behavior.
- **Assert the contract.** Error codes, request bodies and output schemas are contracts; assert them in the test that exercises them. Leave description text out of other tests: the tool-list snapshot holds all of it for review (see "Running LLM Evals"). Leave copy and CSS values to the screenshot and readability checks.

There is no coverage target. `pnpm test:coverage` shows untested code to look at, not a number to reach.

## Reviewing MCP Apps results

Run `pnpm review:ui` and open `coverage/ui-review/index.html` in a browser. The preview loads the same HTML that clients read from the MCP server. Choose a tool, then a result or lifecycle state. Switch the theme and width to check the same view at 320 px or full width. The theme control changes the host page and the host context together, as a real host does, and the host sends the spec's standard style variables. Add `?no-host-styles` to the URL to check a host that sends no `styles`. Add `?plain-proxy` to use a sandbox proxy that does not set a color scheme, as some hosts do. It works offline with fixture analytics and feedback data. Open the adjacent `landing.html` to try the public installation page and its embedded traffic chart. Both documents are included in the CI review artifact.

To run the browser checks, install Chromium and WebKit with `pnpm exec playwright install --only-shell chromium webkit`. Run `pnpm test:ui` to build the preview and test it in Chromium and WebKit with the MCP Apps SDK host bridge. The checks cover all five tools, error and empty results, keyboard inspection, table paging, and host theme and size changes. For each tool, on light and dark devices and hosts, they compare the painted pixels with the host surface. With `?plain-proxy` they compare only the lightness, because the proxy's canvas can differ a little from the host surface. They also check that each kind of text, in the chart and in the data table, has at least 4.5:1 contrast with the pixels behind it. The landing page chart gets the same check. Each of these checks saves a screenshot in `coverage/ui-review/screens/`. CI also publishes the preview and the screenshots as the **mcp-apps-preview** artifact, also when a check fails. Look at the screenshots of each PR that changes `src/ui`.

The view does not use the SDK's `App` class, so it must do what the SDK helpers do for a View. Follow "View Behavior" in the [MCP Apps specification](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx). For example, `applyDocumentTheme` sets the theme on the document root, not on an element. If the color scheme of a document root differs from that of its iframe element, the browser paints an opaque background in the document's scheme. The sandbox proxy applies the theme that it relays to its own root, so the host, the proxy and the view always use the same scheme.

To check the deployed hostname before launch, run `pnpm verify:hosted --baseline`. After the Worker release and the exact-root Access override, run `pnpm verify:hosted` from the released commit. The check verifies the landing document, bearer challenge, OAuth challenge, and discovery metadata. Set `PLAUSIBLE_API_KEY` and `PLAUSIBLE_SITE_ID` and add `--read` to check authenticated discovery, read the shipped app after launch, and query traffic. Also run a traffic query through an existing SSO connector to check the authenticated `/internal` path. The checker prints no analytics rows or credentials.

The read-only report check exercises site discovery, goal and property metadata, AI referral breakdowns, a two-dimensional report and ranked changes against Plausible Cloud. Run `pnpm build`, then `node --env-file=.env.local evals/check-reports.mjs stdio` or use `worker` for the local Cloudflare runtime. After release, `hosted` checks the same calls against the deployed endpoint. It uses `PLAUSIBLE_SITE_ID` or the first accessible site and prints timings and result shape checks. Add `--compare` to verify that one advanced query returns the same assistant, landing page and visit counts as the separate breakdowns. This bounded comparison uses the preceding 30 completed UTC dates and prints call counts and elapsed time.

## Adding a New Tool

1. Create `src/tools/your-tool.ts`, starting from the closest existing tool. A tool that queries Plausible exports `register(server, client, defaultSiteId?, offerFeedback?)` and wraps its callback in `toolHandler`, which turns errors into the shared error result — copy `get-timeseries.ts`. A tool that does not query Plausible needs no client — copy `send-feedback.ts`.
2. Declare an `outputSchema` and return `structuredContent` alongside the text block. Every tool does this; query-shaped results reuse `queryResultOutputSchema` and `buildQueryStructuredContent` from `src/schemas.ts`.
3. Set `annotations` to describe what the tool really does. The query tools are read-only; `send_feedback` writes to Sentry, so it sets `readOnlyHint: false`.
4. Register it in `src/server.ts`. If it queries Plausible, also add its name to `TOOL_NAMES` in `src/errors.ts`, which `toolHandler` and `send_feedback` accept.
5. Add tests in `__tests__/tools/your-tool.test.ts` through the harness (see "Writing tests"), and add its output schema to `OUTPUT_SCHEMAS` in `__tests__/harness.ts`. If the tool queries Plausible, add it to `QUERY_TOOLS` in `__tests__/harness.ts` so the shared checks run for it too.
6. Add an eval case in `evals/cases.ts`. Evals grade whether a model picks the right tool from a plain-language prompt, so this applies to tools a user would ask for in words — `send_feedback` has none.

## Running LLM Evals

Requires an OpenRouter API key:

```bash
OPENROUTER_API_KEY=sk-or-... pnpm eval
```

The model defaults to `anthropic/claude-sonnet-5`; override it with `OPENROUTER_MODEL`.

A model can choose differently on each run, so one run cannot show that a wording change helped. Set `EVAL_RUNS` to run each case more than once, and `EVAL_CASE` to run only the cases whose name contains that text:

```bash
EVAL_RUNS=10 EVAL_CASE="conversion rate" pnpm eval
```

To show that a change helped, run the same cases the same number of times on `main` and on your branch, and compare the pass counts.

`__tests__/tool-list.test.ts` keeps a snapshot of the server instructions and of every tool's description and schema. Agents choose tools and arguments from this text only. If you change it, the snapshot test fails. Run the evals, then update the snapshot with `pnpm test -u`.

## Turning Feedback into Evals

The `send_feedback` tool files reports as User Feedback issues in Sentry. For each report of kind `confusing` or `broken`, add an eval case that reproduces the agent's mistake. Make sure that the case fails before your fix and passes after it. Put the Sentry issue ID in a comment above the case.

## Testing the MCP Server Locally

Put your Plausible key in `.env.local` (copy `.env.example`), then:

```bash
pnpm inspect       # build + open the MCP Inspector UI, auto-connected to the server
pnpm inspect:cli   # headless: build + print the tool list (handy for a quick check or CI)
```

Both read [`mcp.json`](./mcp.json), which launches the server with
`node --env-file-if-exists=.env.local` — so your key loads from `.env.local` when it's
there, and falls back to whatever `PLAUSIBLE_API_KEY` is already in the environment when
it isn't (e.g. in CI). No need to paste it anywhere. `inspect` opens the browser UI (it
prints a pre-authed `http://localhost:6274/?...` URL); `inspect:cli` just prints
`tools/list` and exits.

## Pull Requests

- Make sure `pnpm check` passes
- Keep PRs focused — one feature or fix per PR
- Your **PR title becomes the changelog line** for the next release, so write it for a reader (see Releasing below)

## Releasing

Releases are automated with [craft](https://github.com/getsentry/craft). **Don't bump the version in `package.json` or edit `CHANGELOG.md` by hand** — both are generated, and CI fails a PR that changes either.

1. Merge your PR to `main`. The changelog is auto-generated from merged PR titles since the last tag (`.craft.yml` → `changelog.policy: auto`).
2. A maintainer runs the **Release** workflow (Actions → Release → _Run workflow_) and selects the bump type (`patch` / `minor` / `major`).
3. craft cuts a `release/X.Y.Z` branch, then publishes a git tag and GitHub release once CI is green.
4. The published GitHub release starts the **Deploy** workflow. It deploys the Worker from the tag and uploads its sourcemaps to Sentry, using the `CLOUDFLARE_API_TOKEN` and `SENTRY_AUTH_TOKEN` secrets of the `production` environment.

5. For a release that changes `src/ui`, open one tool result in Claude.ai in the light theme and in the dark theme after the deploy. Compare it with the CI screenshots. If it is different, roll back.

If the **Release** workflow says that a release is already pending, find that version's publish request in [getsentry/publish](https://github.com/getsentry/publish/issues) and finish that release: get the request accepted, or fix what stopped it. Start over only when the request was never accepted and newer changes replace it: the person who requested it comments `#retract` on it and closes it. Then check that the `release/X.Y.Z` branch holds only craft's changes (`CHANGELOG.md` and the version in `package.json` and `src/server.ts`), delete the branch, and run **Release** again.

To redeploy or roll back, run the **Deploy** workflow by hand with a release tag. This works only for tags that contain `bin/deploy-worker.sh`. `pnpm run deploy:worker` does the same deploy from a local checkout. Use `pnpm run`: `pnpm deploy` is a built-in pnpm command, not this script.
