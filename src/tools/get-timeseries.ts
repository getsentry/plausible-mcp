import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { appToolMeta } from "../ui/resource.js";
import { PLAUSIBLE_MAX_ROWS } from "../plausible.js";
import type { PlausibleClient } from "../plausible.js";
import { toolHandler, UserFacingError } from "../errors.js";
import {
  siteIdSchemaFor,
  dateRangeSchema,
  pageSchema,
  goalSchema,
  metricsSchema,
  propertyFiltersSchema,
  DEFAULT_METRICS,
  buildQueryFilters,
  queryResultOutputSchema,
  buildQueryStructuredContent,
  resolveSiteId,
} from "../schemas.js";

export function register(
  server: McpServer,
  client: PlausibleClient,
  defaultSiteId?: string,
  offerFeedback = false,
) {
  server.registerTool(
    "get_timeseries",
    {
      title: "Get Timeseries",
      description:
        "Get traffic and conversion metrics over time for a site or specific page. Use to spot trends and changes around deploys.",
      _meta: appToolMeta,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
      outputSchema: queryResultOutputSchema,
      inputSchema: z.strictObject({
        site_id: siteIdSchemaFor(defaultSiteId),
        date_range: dateRangeSchema,
        granularity: z.enum(["hour", "day", "week", "month"]).default("day"),
        page: pageSchema,
        metrics: metricsSchema,
        goal: goalSchema,
        property_filters: propertyFiltersSchema,
      }),
    },
    toolHandler("get_timeseries", offerFeedback, async (args) => {
      const metrics = args.metrics ?? DEFAULT_METRICS;
      const timeKey = `time:${args.granularity}`;
      const result = await client.query({
        site_id: resolveSiteId(args.site_id, defaultSiteId),
        metrics,
        date_range: args.date_range,
        dimensions: [timeKey],
        filters: buildQueryFilters(args),
      });
      // Plausible stops at its row limit without saying so; returning the rows would
      // present a series that silently ends early.
      if (result.results.length >= PLAUSIBLE_MAX_ROWS) {
        throw new UserFacingError(
          `This query reached Plausible's ${PLAUSIBLE_MAX_ROWS.toLocaleString("en-US")}-bucket limit, so later buckets may be missing. Narrow date_range or use a coarser granularity.`,
        );
      }
      const structuredContent = buildQueryStructuredContent(result, metrics, [timeKey]);
      const { notes } = structuredContent;
      return {
        content: [{ type: "text", text: JSON.stringify({ ...result, notes }, null, 2) }],
        structuredContent,
      };
    }),
  );
}
