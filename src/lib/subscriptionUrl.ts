/**
 * Where subscription links point.
 *
 * This is deliberately not `AUTH_URL`: the web panel and the subscription
 * endpoint live on different hosts, and a link built from the panel's origin
 * sends clients to the dashboard, which answers with a login redirect. The order
 * is explicit first (`SUB_BASE_URL`), then the long-standing `BASE_DOMAIN`, then
 * the panel origin as a last resort for single-host development.
 */
export function subscriptionBaseUrl(): string {
  const base =
    process.env.SUB_BASE_URL ||
    process.env.BASE_DOMAIN ||
    process.env.AUTH_URL ||
    'http://localhost:3000';
  return base.replace(/\/+$/, '');
}

/**
 * Builds the full subscription URL from the configured path template.
 *
 * `SUB_PATH` is an operator setting (`/[token]` by default) and may carry any
 * prefix; only the placeholder is substituted, so a custom layout keeps working.
 */
export function buildSubscriptionUrl(token: string, subPath: string | undefined): string {
  const template = subPath && subPath.length > 0 ? subPath : '/[token]';
  const path = template.replace('[token]', token);
  return `${subscriptionBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}
