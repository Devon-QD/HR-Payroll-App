/**
 * Pure direct-message rules (no Prisma, no crypto). Client-safe.
 */

import { APP_TIME_ZONE } from "@/src/lib/today";

/** Organisation setting (`core.domain_settings`). Absent row = OFF. */
export const MESSAGES_SETTING_CODE = "messages.enabled";

/** People in a conversation, including whoever starts it. */
export const MAX_CONVERSATION_PARTICIPANTS = 12;
export const MESSAGE_MAX_LENGTH = 4000;
export const GROUP_TITLE_MAX_LENGTH = 80;
export const RETENTION_CHOICES: ReadonlyArray<{ days: number | null; label: string }> = [
  { days: null, label: "Keep (default)" },
  { days: 365, label: "1 year" },
  { days: 730, label: "2 years" },
  { days: 1825, label: "5 years" },
];

export type MessagesSettings = {
  enabled: boolean;
  /** Message bodies older than this are cleared by the retention job. Null = keep. */
  retentionDays: number | null;
};

export function parseMessagesSettings(value: unknown): MessagesSettings {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const allowed = new Set(RETENTION_CHOICES.map((c) => c.days).filter((d): d is number => d != null));
  const retention = typeof v.retentionDays === "number" && allowed.has(v.retentionDays) ? v.retentionDays : null;
  return { enabled: v.enabled === true, retentionDays: retention };
}

export type BodyCheck = { ok: true; body: string } | { ok: false; message: string };

/** Trims surrounding blank lines/space; rejects empty and over-long text. */
export function normaliseMessageBody(raw: unknown): BodyCheck {
  if (typeof raw !== "string") return { ok: false, message: "Write a message first." };
  const body = raw.replace(/\r\n?/g, "\n").replace(/^\s+|\s+$/g, "");
  if (!body) return { ok: false, message: "Write a message first." };
  if (body.length > MESSAGE_MAX_LENGTH) {
    return { ok: false, message: `Messages can be up to ${MESSAGE_MAX_LENGTH.toLocaleString("en-GB")} characters.` };
  }
  return { ok: true, body };
}

export function normaliseGroupTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = raw.replace(/\s+/g, " ").trim().slice(0, GROUP_TITLE_MAX_LENGTH);
  return title || null;
}

/** One DIRECT conversation per pair, whoever starts it. */
export function directKeyFor(a: string, b: string): string {
  return [a, b].sort().join(":");
}

export type ParticipantCheck =
  | { ok: true; others: string[]; kind: "DIRECT" | "GROUP" }
  | { ok: false; message: string };

/**
 * Validates the people picked for a new conversation. `messageable` is the
 * set of user ids the viewer may message (same organisation, active, not
 * Board, holding messages.use).
 */
export function checkNewConversationParticipants(input: {
  viewerId: string;
  requested: readonly unknown[];
  messageable: ReadonlySet<string>;
}): ParticipantCheck {
  const others = [
    ...new Set(input.requested.filter((id): id is string => typeof id === "string" && id !== input.viewerId)),
  ];
  if (others.length === 0) return { ok: false, message: "Choose at least one person." };
  if (others.length + 1 > MAX_CONVERSATION_PARTICIPANTS) {
    return { ok: false, message: `A conversation can have up to ${MAX_CONVERSATION_PARTICIPANTS} people.` };
  }
  if (others.some((id) => !input.messageable.has(id))) {
    return { ok: false, message: "One or more of those people can't receive messages." };
  }
  return { ok: true, others, kind: others.length === 1 ? "DIRECT" : "GROUP" };
}

/**
 * Only the sender deletes their own message, at any time (owner decision,
 * 2 Dec 2026). Nobody else can — administrators included.
 */
export function canDeleteMessage(
  message: { senderUserId: string; deletedAt: Date | null; kind: string },
  viewerId: string,
): boolean {
  return message.kind === "MESSAGE" && message.senderUserId === viewerId && message.deletedAt == null;
}

/** DIRECT conversations: the other person's user id, from the pair key. */
export function otherInDirectKey(directKey: string | null, viewerId: string): string | null {
  if (!directKey) return null;
  const [a, b] = directKey.split(":");
  if (a === viewerId) return b ?? null;
  if (b === viewerId) return a ?? null;
  return null;
}

/**
 * Deleting a conversation removes it for the person only. When nobody is
 * left in it, the conversation, its messages and its data key are erased.
 */
export function shouldShredAfterLeaving(activeParticipantsBefore: number): boolean {
  return activeParticipantsBefore <= 1;
}

/** Header lock line. */
export function lockLine(activeParticipants: number): string {
  if (activeParticipants <= 1) return "Only you can read this conversation";
  if (activeParticipants === 2) return "Only the 2 of you can read this conversation";
  return `Only the ${activeParticipants} of you can read this conversation`;
}

/**
 * Delivery state of the viewer's latest message: "Seen" once every other
 * current participant has read past it; in groups "Seen by k".
 */
export function seenLabel(
  messageCreatedAt: Date,
  othersLastReadAt: ReadonlyArray<Date | null>,
): string | null {
  if (othersLastReadAt.length === 0) return null;
  const seen = othersLastReadAt.filter((at) => at != null && at.getTime() >= messageCreatedAt.getTime()).length;
  if (seen === 0) return null;
  if (seen === othersLastReadAt.length) return othersLastReadAt.length === 1 ? "Seen" : "Seen by everyone";
  return `Seen by ${seen}`;
}

/** Calendar day on the business clock, "YYYY-MM-DD". */
export function businessDayKey(at: Date): string {
  return at.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });
}

/** "Today", "Yesterday", "Mon 30 Nov", "12 Jan 2027" for day separators. */
export function daySeparatorLabel(at: Date, now: Date = new Date()): string {
  const diff = Math.round((Date.parse(businessDayKey(now)) - Date.parse(businessDayKey(at))) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  const sameYear = businessDayKey(at).slice(0, 4) === businessDayKey(now).slice(0, 4);
  return at.toLocaleDateString("en-GB", {
    weekday: diff > 1 && diff < 7 ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

export function timeLabel(at: Date): string {
  return at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
}

/** Messages grouped under day separators, in order. */
export function groupByDay<T extends { createdAt: string }>(
  messages: readonly T[],
): Array<{ day: string; messages: T[] }> {
  const groups: Array<{ day: string; messages: T[] }> = [];
  for (const m of messages) {
    const day = businessDayKey(new Date(m.createdAt));
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.messages.push(m);
    else groups.push({ day, messages: [m] });
  }
  return groups;
}

/** One-line preview for the conversation list (the participant's own view). */
export function previewLine(text: string, max = 80): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** Key of the composer: Enter sends, Shift+Enter is a new line. */
export function composerKeyAction(event: {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
}): "send" | "newline" | null {
  if (event.key !== "Enter" || event.isComposing) return null;
  return event.shiftKey ? "newline" : "send";
}

/** Conversation list time: "09:12", "Yesterday", "Fri", "12 Jan". */
export function listTimeLabel(at: Date, now: Date = new Date()): string {
  const diff = Math.round((Date.parse(businessDayKey(now)) - Date.parse(businessDayKey(at))) / 86_400_000);
  if (diff === 0) return timeLabel(at);
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return at.toLocaleDateString("en-GB", { weekday: "short", timeZone: APP_TIME_ZONE });
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: APP_TIME_ZONE });
}
