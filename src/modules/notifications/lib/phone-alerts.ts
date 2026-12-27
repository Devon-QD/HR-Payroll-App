/**
 * Phone alerts: a phone buzzes to say something new is in the app. The alert
 * goes through the phone maker's own service (Apple, Google, Mozilla or
 * Microsoft), so it carries no text at all: no names, no subject, nothing
 * about pay or leave. Off until the organisation turns it on, and then only
 * on the phones where a person turned it on themselves. Client-safe.
 */
export const PHONE_ALERTS_SETTING_CODE = "notifications.phone_alerts";

/** One alert at most in this time: a busy morning is one buzz, not ten. */
export const PHONE_ALERT_GAP_MS = 10 * 60_000;

export function parsePhoneAlertsSetting(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>).enabled === true);
}

const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

/** The phone maker's address for one phone, or null when it is not one of theirs. The server calls nothing else. */
export function phoneAlertEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    return SERVICES.some((service) => service.test(url.hostname)) ? url.href : null;
  } catch {
    return null;
  }
}

/** Whether this phone may be alerted again now. */
export function mayAlert(lastSentAt: Date | null, now: Date): boolean {
  return !lastSentAt || now.getTime() - lastSentAt.getTime() >= PHONE_ALERT_GAP_MS;
}
