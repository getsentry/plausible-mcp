import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { appToolMeta } from "../ui/resource.js";
import { TOOL_NAMES } from "../errors.js";
import { recordMcpClientInfo } from "../mcp-telemetry.js";
import { sentrySdk } from "../sentry-sdk.js";
import { anonymizeEventWithoutEmail, scrubFeedbackText } from "../redaction.js";

// Sentry truncates User Feedback messages beyond this length.
const FEEDBACK_MAX_LENGTH = 4096;

/**
 * Files the calling agent's feedback as Sentry User Feedback, linked to the active trace.
 * Registered only where Sentry runs (`ServerConfig.enableFeedbackTool`).
 *
 * Keep the kind/impact values and the `mcp_agent` source in step with getsentry/sentry-mcp's
 * `submit_feedback_to_sentry_team`, so reports from both servers triage the same way.
 *
 * The text is untrusted caller input: it is bounded by the schema, scrubbed, and passed to
 * Sentry as data, never interpreted. `Sentry.captureFeedback` produces `type: "feedback"`
 * events, which never reach `beforeSend` — so the privacy guardrail is attached directly to
 * this call's scope instead.
 */
export function register(server: McpServer, apiKey: string) {
  server.registerTool(
    "send_feedback",
    {
      title: "Send Feedback",
      description:
        "Send feedback about this server to its maintainers, not to Plausible. Use it at most once per task, after you finish or give up, when a tool was missing, broken, or confusing.",
      _meta: { ...appToolMeta, ui: { ...appToolMeta.ui, visibility: ["model"] } },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      outputSchema: z.object({ feedback_id: z.string() }),
      inputSchema: z.strictObject({
        task: z.string().min(1).max(200).describe("What the user asked you to do"),
        kind: z
          .enum(["missing", "broken", "confusing", "idea"])
          .describe(
            "missing: no tool or argument for it; broken: an error or wrong data; confusing: an unclear description, error, or result; idea: an improvement",
          ),
        impact: z.enum(["blocked", "worked_around", "friction"]),
        description: z
          .string()
          .min(10)
          .max(FEEDBACK_MAX_LENGTH)
          .describe("The call you made, what happened, and what you expected"),
        tool_name: z.enum(TOOL_NAMES).optional(),
      }),
    },
    (args, ctx) => {
      const sentry = sentrySdk();
      if (!sentry) throw new Error("send_feedback needs the Sentry SDK installed.");
      recordMcpClientInfo(ctx);
      const header = args.tool_name
        ? `Task: ${args.task}\nTool: ${args.tool_name}`
        : `Task: ${args.task}`;
      const message = scrubFeedbackText(`${header}\n\n${args.description}`, apiKey).slice(
        0,
        FEEDBACK_MAX_LENGTH,
      );
      const feedbackId = sentry.withScope((scope) => {
        scope.addEventProcessor((event) => {
          anonymizeEventWithoutEmail(event);
          return event;
        });
        return sentry.captureFeedback({
          message,
          source: "mcp_agent",
          tags: {
            "feedback.kind": args.kind,
            "feedback.impact": args.impact,
            ...(args.tool_name && { "feedback.tool": args.tool_name }),
          },
        });
      });

      const result = { feedback_id: feedbackId };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
}
