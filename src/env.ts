interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Worker environment bindings. See README "Configuration" for setup and secret mapping. */
export interface Env {
  LANDING_HOSTNAME?: string;
  // Plausible
  PLAUSIBLE_BASE_URL?: string;
  PLAUSIBLE_DEFAULT_SITE_ID?: string;
  /** Shared Plausible API key used by the Access-protected /internal endpoint. */
  PLAUSIBLE_API_KEY?: string;

  // Sentry
  /**
   * Sentry DSN for the Worker's own telemetry. Set as a secret on deployments that
   * want Sentry (`wrangler secret put SENTRY_DSN`); leave unset to run without it.
   */
  SENTRY_DSN?: string;
  SENTRY_RELEASE?: string;

  /**
   * Optional: comma-separated email domain(s) allowed to sign in to /internal (the "@"
   * is optional, e.g. "acme.com" or "acme.com,contractors.acme.com"). Defaults to
   * "sentry.io". Self-hosters must set this to their own domain(s) — the upstream Access
   * policy alone is not enough, the verified email is also checked here.
   */
  ALLOWED_EMAIL_DOMAIN?: string;

  /**
   * Optional: comma-separated Cloudflare Access service-token client IDs (e.g.
   * "abc123.access") allowed to call /internal without a user identity. Service-token
   * JWTs carry no email, so the ALLOWED_EMAIL_DOMAIN gate cannot apply; unset means
   * every service token is rejected.
   */
  ALLOWED_SERVICE_TOKEN_IDS?: string;

  /** Comma-separated hostname allowlist for MCP Host-header validation. Unset answers 500. */
  MCP_ALLOWED_HOSTNAMES?: string;
  /** Browser Origin hostnames allowed to call the Access-authenticated /internal endpoint. */
  MCP_ALLOWED_ORIGIN_HOSTNAMES?: string;

  // Cloudflare bindings
  RATE_LIMITER?: RateLimiter;

  // Cloudflare Access (Managed OAuth fronting /internal). /internal answers 500 without both.
  /** e.g. https://<team>.cloudflareaccess.com — used for the assertion JWKS + issuer check. */
  CF_ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's Application Audience (AUD) tag — checked against the token `aud`. */
  CF_ACCESS_AUD?: string;
}
