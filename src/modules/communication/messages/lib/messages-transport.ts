/**
 * Direct messages must not be switched on while the app is served over
 * plain HTTP (owner decision: after the HTTPS cut-over). The public address
 * is APP_BASE_URL; outside production a localhost address is accepted for
 * development.
 */
export function isServedOverHttps(env: NodeJS.ProcessEnv = process.env): boolean {
  const base = env.APP_BASE_URL?.trim() ?? "";
  if (/^https:\/\//i.test(base)) return true;
  if (env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(base || "http://localhost")) {
    return true;
  }
  return false;
}
