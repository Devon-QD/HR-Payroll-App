/**
 * Session cookie Secure flag.
 *
 * Defaults: secure in production when APP_BASE_URL is https (or unset and
 * NODE_ENV=production). Override with AUTH_COOKIE_SECURE=true|false —
 * required for HTTP LAN deploys (e.g. http://10.1.1.40:3002).
 */
export function resolveSessionCookieSecure(): boolean {
  const explicit = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === "true" || explicit === "1") return true;
  if (explicit === "false" || explicit === "0") return false;

  const base = process.env.APP_BASE_URL?.trim() ?? "";
  if (base.startsWith("http://")) return false;
  if (base.startsWith("https://")) return true;

  return process.env.NODE_ENV === "production";
}
