/**
 * Per-user notification preferences (client-safe). Stored as JSON on
 * `core.user_notification_preferences`; a missing row or key means the
 * default below. The daily digest is opt-in per user AND off for the
 * organisation until an administrator switches it on.
 */

export const NOTIFICATION_TYPES = [
  {
    key: "leave",
    label: "Leave approvals",
    description: "Leave waiting for your approval or acknowledgement.",
  },
  {
    key: "appraisals",
    label: "Appraisals",
    description: "Appraisals waiting for you to rate, answer, check or sign.",
  },
  {
    key: "my_requests",
    label: "Your own requests",
    description: "Where your leave and appraisals have reached. A final decision always shows in the app.",
  },
  {
    key: "payroll",
    label: "Pay-run and payment approvals",
    description: "Pay runs and payment (ACH) batches waiting for a second person.",
  },
  {
    key: "reminders",
    label: "Contract, probation and document reminders",
    description: "Contracts and probation periods ending soon, and licences, permits and certificates running out.",
  },
  {
    key: "announcements",
    label: "Announcements",
    description: "New announcements, changes that need acknowledging again, and reminders.",
  },
  {
    key: "profile_changes",
    label: "Profile and bank changes",
    description: "Changes to personal or bank details: your own, and ones waiting for your approval.",
  },
  {
    key: "comments",
    label: "Comments and mentions",
    description: "Notes on a record that mention you, and replies in your notes with HR.",
  },
  {
    key: "system",
    label: "System health",
    description: "Administrators: the app was unavailable, the virus scanner or storage has a problem, or background jobs failed.",
  },
  {
    key: "helpdesk",
    label: "Help desk",
    description: "Replies to your requests, and new requests for the desks you handle. Confidential requests never show details in email.",
  },
] as const;

export type NotificationTypeKey = (typeof NOTIFICATION_TYPES)[number]["key"];
export type NotificationChannel = "inApp" | "email";
export type ChannelPreference = { inApp: boolean; email: boolean };
export type NotificationPreferences = Record<NotificationTypeKey, ChannelPreference>;

export const DEFAULT_CHANNELS: ChannelPreference = { inApp: true, email: true };

export function defaultNotificationPreferences(): NotificationPreferences {
  return Object.fromEntries(
    NOTIFICATION_TYPES.map((t) => [t.key, { ...DEFAULT_CHANNELS }]),
  ) as NotificationPreferences;
}

export function parseNotificationPreferences(value: unknown): NotificationPreferences {
  const result = defaultNotificationPreferences();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const record = value as Record<string, unknown>;
  for (const type of NOTIFICATION_TYPES) {
    const entry = record[type.key];
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      result[type.key] = {
        inApp: typeof e.inApp === "boolean" ? e.inApp : DEFAULT_CHANNELS.inApp,
        email: typeof e.email === "boolean" ? e.email : DEFAULT_CHANNELS.email,
      };
    }
  }
  return result;
}

/** Reads the preferences form (checkbox names `<type>.<channel>`). */
export function preferencesFromForm(formData: FormData): NotificationPreferences {
  const result = defaultNotificationPreferences();
  for (const type of NOTIFICATION_TYPES) {
    result[type.key] = {
      inApp: formData.get(`${type.key}.inApp`) === "on",
      email: formData.get(`${type.key}.email`) === "on",
    };
  }
  return result;
}

/** Organisation setting (`core.domain_settings`, code below). Absent = off. */
export const DIGEST_SETTING_CODE = "notifications.digest";

export type DigestSettings = { enabled: boolean; hourLocal: number };

export function parseDigestSettings(value: unknown): DigestSettings {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const hour = typeof v.hourLocal === "number" && v.hourLocal >= 0 && v.hourLocal <= 23 ? Math.floor(v.hourLocal) : 7;
  return { enabled: v.enabled === true, hourLocal: hour };
}

/**
 * Is a digest due for this user now? Once per local calendar day, at or
 * after the organisation's hour (Trinidad and Tobago, UTC−4, no DST).
 */
export function isDigestDue(input: {
  now: Date;
  lastSentAt: Date | null;
  hourLocal: number;
  utcOffsetHours?: number;
}): boolean {
  const offset = input.utcOffsetHours ?? -4;
  const local = new Date(input.now.getTime() + offset * 3_600_000);
  if (local.getUTCHours() < input.hourLocal) return false;
  if (!input.lastSentAt) return true;
  const lastLocal = new Date(input.lastSentAt.getTime() + offset * 3_600_000);
  return lastLocal.toISOString().slice(0, 10) !== local.toISOString().slice(0, 10);
}
