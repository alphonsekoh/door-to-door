/*
 * The headers every response carries, pages, API, static files and the PWA's
 * alike. One build-time list rather than config keys: next.config.ts applies
 * it in headers(), which `next build` evaluates with no config file (D-13-4).
 */

export type ResponseHeader = { key: string; value: string };

/*
 * Enforced (#146). Reverting to report-only is this one name:
 * "Content-Security-Policy-Report-Only".
 */
export const CSP_HEADER = "Content-Security-Policy";

/*
 * 'unsafe-inline' because nonces need every page rendered per request, and the
 * prerendered /offline the worker precaches is not; Next's inline RSC scripts
 * and React's style attributes need it. data: is the noise texture in
 * globals.css. No upgrade-insecure-requests: it would break plain-http runs,
 * and HSTS covers it.
 */
function contentSecurityPolicy(development: boolean): string {
  /* next dev evaluates its hot-reload modules; a production build does not. */
  const scripts = development ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self' 'unsafe-inline'";
  return [
    "default-src 'self'",
    `script-src ${scripts}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders({ development }: { development: boolean }): ResponseHeader[] {
  return [
    { key: CSP_HEADER, value: contentSecurityPolicy(development) },
    /*
     * includeSubDomains is safe only on a host with no http-only subdomains.
     * Production is a www host whose apex only redirects to it, so it reaches
     * no sibling on the apex; an operator serving the app at a shared apex
     * should drop it. No preload: that list is hard to leave (#146).
     */
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    /* Redundant with frame-ancestors; covers browsers that ignore it. */
    { key: "X-Frame-Options", value: "DENY" },
  ];
}
