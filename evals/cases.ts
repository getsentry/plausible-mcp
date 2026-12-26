import { z } from "zod";

/** The tool arguments the cases read. Arguments of the wrong type fail the case. */
export const evalArgsSchema = z.looseObject({
  site_id: z.string().optional(),
  date_range: z.string().optional(),
  period_a: z.string().optional(),
  period_b: z.string().optional(),
  page: z.string().optional(),
  goal: z.string().optional(),
  dimension: z.string().optional(),
  dimensions: z.array(z.string()).optional(),
  kind: z.string().optional(),
  direction: z.string().optional(),
  metrics: z.array(z.string()).optional(),
  property_filters: z
    .array(
      z.looseObject({ property: z.string().optional(), values: z.array(z.string()).optional() }),
    )
    .optional(),
});
export type EvalArgs = z.infer<typeof evalArgsSchema>;

export interface EvalCase {
  name: string;
  prompt: string;
  expectedTool: string;
  assertions: (args: EvalArgs) => string[];
}

const MS_PER_DAY = 86_400_000;

/**
 * The first day, last day and length of a range of whole days: "YYYY-MM-DD,YYYY-MM-DD", or
 * the same days as datetimes from 00:00:00 to 23:59:59 at any offset.
 */
function dayRange(
  value: string | undefined,
): { first: string; last: string; days: number } | undefined {
  const offset = String.raw`(?:Z|[+-]\d{2}:\d{2})`;
  const match = new RegExp(
    String.raw`^(\d{4}-\d{2}-\d{2})(?:T00:00:00${offset})?,(\d{4}-\d{2}-\d{2})(?:T23:59:59${offset})?$`,
  ).exec(value ?? "");
  if (!match) return undefined;
  const [, first, last] = match;
  return { first, last, days: (Date.parse(last) - Date.parse(first)) / MS_PER_DAY + 1 };
}

/** No errors when the expectation holds, otherwise the one message. */
const errorUnless = (holds: boolean | undefined, message: string): string[] =>
  holds ? [] : [message];

const pageErrors = (args: EvalArgs, path: string) =>
  errorUnless(args.page?.includes(path), `Expected page to include "${path}", got "${args.page}"`);

const dimensionErrors = (args: EvalArgs, dimension: string) =>
  errorUnless(
    args.dimension === dimension,
    `Expected dimension "${dimension}", got "${args.dimension}"`,
  );

/** Omitted metrics pass: the tool's defaults then apply. */
const metricErrors = ({ metrics }: EvalArgs, metric: string) =>
  errorUnless(
    !metrics || metrics.includes(metric),
    `Expected metrics to include "${metric}", got ${JSON.stringify(metrics)}`,
  );

const filterErrors = (args: EvalArgs, property: string, value: string) =>
  errorUnless(
    args.property_filters?.some((f) => f.property === property && f.values?.includes(value)),
    `Expected a property_filters entry for ${property}=${value}, got ${JSON.stringify(args.property_filters)}`,
  );

/** The week after starts on the deploy day (2024-03-15) or the day after it. */
function weekAfterDeployErrors(args: EvalArgs): string[] {
  const after = dayRange(args.period_b);
  return errorUnless(
    after?.days === 7 && ["2024-03-15", "2024-03-16"].includes(after.first),
    `Expected period_b to be the 7 days from 2024-03-15 or 2024-03-16, got "${args.period_b}"`,
  );
}

/** The week before ends the day before the deploy, whether given or left to compare_periods. */
function weekBeforeDeployErrors(args: EvalArgs): string[] {
  if (args.period_a === undefined) {
    return errorUnless(
      dayRange(args.period_b)?.first === "2024-03-15",
      "Without period_a, period_b must start on 2024-03-15 so the computed week before ends on 2024-03-14",
    );
  }
  const before = dayRange(args.period_a);
  return errorUnless(
    before?.days === 7 && before.last === "2024-03-14",
    `Expected period_a to be the 7 days ending 2024-03-14, got "${args.period_a}"`,
  );
}

export const cases: EvalCase[] = [
  {
    name: "November - AI referral sources",
    prompt: "Which AI assistants sent visits to example.com in the last 30 days?",
    expectedTool: "get_breakdown",
    assertions: (args) =>
      errorUnless(
        args.dimension === "visit:source" &&
          args.metrics?.includes("visits") &&
          args.property_filters?.some(
            (f) => f.property === "visit:channel" && f.values?.includes("AI Assistants"),
          ),
        "Expected visits by source in the AI Assistants channel",
      ),
  },
  {
    // Feedback PLAUSIBLE-MCP-W. Execute the result schema regression in the MCP tests too.
    name: "November - purchase revenue by source",
    prompt:
      "How much purchase revenue came from each utm_source for the Purchase goal on example.com in the last month?",
    expectedTool: "get_breakdown",
    assertions: (args) =>
      errorUnless(
        args.goal === "Purchase" &&
          args.dimension === "visit:utm_source" &&
          args.metrics?.includes("total_revenue"),
        "Expected goal-filtered revenue by campaign source",
      ),
  },
  {
    name: "November - discover sites",
    prompt: "Which sites does this Plausible API key cover?",
    expectedTool: "list_sites",
    assertions: () => [],
  },
  {
    name: "November - configured goals",
    prompt: "What goals are configured for example.com, even ones with no conversions?",
    expectedTool: "get_site_metadata",
    assertions: (args) => errorUnless(args.kind === "goals", "Expected configured goals"),
  },
  {
    name: "November - pages losing traffic",
    prompt:
      "Which pages on example.com lost the most pageviews last week compared with the week before?",
    expectedTool: "compare_breakdown",
    assertions: (args) =>
      errorUnless(
        args.dimension === "event:page" && args.direction === "losses",
        "Expected pageview losses",
      ),
  },
  {
    name: "November - two-dimensional report",
    prompt:
      "Give me one table of visits to example.com for the last 30 days, grouped by both source and landing page together.",
    expectedTool: "query_stats",
    assertions: (args) =>
      errorUnless(
        args.dimensions?.includes("visit:source") && args.dimensions.includes("visit:entry_page"),
        "Expected both source and landing page dimensions",
      ),
  },

  {
    name: "before/after deploy comparison",
    prompt: "Did traffic to /pricing drop after March 15, 2024? Compare the week before and after.",
    expectedTool: "compare_periods",
    assertions: (args) => [
      ...pageErrors(args, "/pricing"),
      ...weekAfterDeployErrors(args),
      ...weekBeforeDeployErrors(args),
    ],
  },
  {
    name: "daily visitors timeseries",
    prompt: "Show me daily visitors for example.com for the last 30 days.",
    expectedTool: "get_timeseries",
    assertions: (args) =>
      errorUnless(
        args.date_range === "30d" || args.date_range?.includes(","),
        `Expected date_range "30d" or date pair, got "${args.date_range}"`,
      ),
  },
  {
    name: "top pages breakdown",
    prompt: "What are our top pages by traffic this month for example.com?",
    expectedTool: "get_breakdown",
    assertions: (args) => dimensionErrors(args, "event:page"),
  },
  {
    name: "conversion rate query",
    prompt: "What's the signup conversion rate on /pricing for example.com this month?",
    expectedTool: "get_conversions",
    assertions: (args) => [
      ...errorUnless(
        args.goal?.toLowerCase().includes("signup"),
        `Expected goal to contain "signup", got "${args.goal}"`,
      ),
      ...pageErrors(args, "/pricing"),
    ],
  },
  {
    name: "bounce rate week-over-week comparison",
    prompt: "How does this week's bounce rate compare to last week for /blog on example.com?",
    expectedTool: "compare_periods",
    assertions: (args) => [
      ...pageErrors(args, "/blog"),
      ...metricErrors(args, "bounce_rate"),
      // The prompt gives no date, so the only right call is the last 7 days against the
      // 7 days before them, which compare_periods computes when period_a is left out.
      ...errorUnless(
        args.period_b === "7d" && args.period_a === undefined,
        `Expected period_b "7d" and no period_a, got period_a ${JSON.stringify(args.period_a)} and period_b ${JSON.stringify(args.period_b)}`,
      ),
    ],
  },
  {
    name: "traffic by country (human-readable names)",
    prompt: "Which countries send the most visitors to example.com this month? Show country names.",
    expectedTool: "get_breakdown",
    assertions: (args) =>
      errorUnless(
        args.dimension === "visit:country_name" || args.dimension === "visit:country",
        `Expected dimension "visit:country_name" (or "visit:country"), got "${args.dimension ?? ""}"`,
      ),
  },
  {
    name: "breakdown by a custom property",
    prompt:
      "Break down visitors by the custom property `destination_host` for example.com this month.",
    expectedTool: "get_breakdown",
    assertions: (args) => dimensionErrors(args, "event:props:destination_host"),
  },
  {
    name: "filter timeseries by a custom property value",
    prompt:
      "Show daily visitors to example.com over the last 30 days, but only for events where the custom property `plan` is `pro`.",
    expectedTool: "get_timeseries",
    assertions: (args) => filterErrors(args, "plan", "pro"),
  },
  {
    name: "breakdown filtered by a visit-level dimension",
    prompt:
      "What are the top pages on example.com this month for visitors who arrived via the Organic Search channel?",
    expectedTool: "get_breakdown",
    assertions: (args) => [
      ...dimensionErrors(args, "event:page"),
      ...filterErrors(args, "visit:channel", "Organic Search"),
    ],
  },
  {
    // From feedback PLAUSIBLE-MCP-V: an agent read conversion_rate, whose denominator is
    // every visitor in the query, as each row's own rate.
    name: "per-row conversion rate in a goal breakdown",
    prompt:
      "For the Purchase goal, what is the conversion rate of each entry page on example.com over the last 30 days?",
    expectedTool: "get_breakdown",
    assertions: (args) => [
      ...dimensionErrors(args, "visit:entry_page"),
      ...errorUnless(
        args.goal?.toLowerCase().includes("purchase"),
        `Expected goal to contain "purchase", got "${args.goal}"`,
      ),
      ...metricErrors(args, "group_conversion_rate"),
    ],
  },
];
