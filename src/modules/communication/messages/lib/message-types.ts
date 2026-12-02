/** Shapes sent to the browser. Only ever built for a conversation's own participants. */

export type MessagePerson = {
  userId: string;
  name: string;
  initials: string;
  /** Position · department, when known. */
  subtitle: string | null;
};

export type ConversationSummary = {
  id: string;
  kind: "DIRECT" | "GROUP";
  title: string;
  initials: string;
  /** Current participants, including the viewer. */
  participantCount: number;
  lastMessageAt: string;
  preview: string | null;
  previewFromSelf: boolean;
  previewSender: string | null;
  unread: number;
  muted: boolean;
};

export type MessageView = {
  id: string;
  kind: "MESSAGE" | "SYSTEM";
  senderUserId: string;
  senderName: string;
  senderInitials: string;
  mine: boolean;
  /** Null for a deleted (tombstone) or purged message. */
  body: string | null;
  deleted: boolean;
  purged: boolean;
  createdAt: string;
};

export type ConversationDetail = {
  id: string;
  kind: "DIRECT" | "GROUP";
  title: string;
  initials: string;
  subtitle: string | null;
  /** Current participants, the viewer first. */
  participants: MessagePerson[];
  lockLine: string;
  muted: boolean;
  canLeave: boolean;
  messages: MessageView[];
  /** "Seen" / "Seen by 2" for the viewer's latest message. */
  seen: { messageId: string; label: string } | null;
};

export type MessagesBadge = { enabled: boolean; unread: number };
