import type * as Sentry from "@sentry/cloudflare";

type SentrySdk = Pick<
  typeof Sentry,
  | "captureException"
  | "captureFeedback"
  | "getActiveSpan"
  | "metrics"
  | "withScope"
  | "wrapMcpServerWithSentry"
>;

let installed: SentrySdk | undefined;

/**
 * The Worker installs the SDK. Code shared with the STDIO entry point imports only Sentry's
 * types and reports through `sentrySdk()`, because STDIO never runs Sentry and loading the
 * SDK was most of its startup time.
 */
export function installSentrySdk(sdk: SentrySdk): void {
  installed = sdk;
}

export function sentrySdk(): SentrySdk | undefined {
  return installed;
}
