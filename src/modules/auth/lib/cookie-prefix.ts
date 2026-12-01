/**
 * Prefix for the sign-in cookies. Browsers share cookies across ports on the
 * same host, so two deployments on one server (production on :3002 over HTTP,
 * staging on :3443 over HTTPS) would otherwise fight over one cookie name: a
 * Secure staging cookie blocks production's non-secure one and every
 * navigation after sign-in lands back on /login. Staging sets
 * AUTH_COOKIE_PREFIX=qnxus_staging; production keeps the default.
 */
export function resolveAuthCookiePrefix(raw: string | undefined = process.env.AUTH_COOKIE_PREFIX): string {
  const value = raw?.trim() ?? "";
  return /^[a-z][a-z0-9_]{0,39}$/.test(value) ? value : "qnxus";
}
