const PROBE_ORIGIN = "http://internal.invalid";

/**
 * Same-origin path for post-sign-in redirects. Rejects protocol-relative
 * (`//host`), backslash (`/\host` — browsers treat it as `//`), control
 * characters, and anything that resolves to another origin.
 */
export function safeRedirectPath(
  raw: string | null | undefined,
  fallback = "/",
): string {
  const value = raw?.trim();

  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return fallback;
  }

  try {
    const url = new URL(value, PROBE_ORIGIN);

    if (url.origin !== PROBE_ORIGIN) {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
