import {
  getNeedsYouActions,
  type NeedsYouCategory,
  type NeedsYouResult,
} from "@/src/core/dashboard/get-needs-you-actions";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import {
  mapNeedsYouToAttentionItem,
  mapNotificationToAttentionItem,
  mergeAttentionItems,
  notificationIdsCoveredByOperational,
} from "@/src/core/attention/map-attention-items";
import type { AttentionItem } from "@/src/core/attention/types";
import {
  getUserNotifications,
  type UserNotificationInbox,
} from "@/src/modules/notifications/data/get-user-notifications";

export type AttentionInboxOperational = NeedsYouResult & {
  canSeeOps: boolean;
};

export type AttentionInbox = {
  userId: string;
  userName: string;
  /** Live queue items — same payload as dashboard Needs you. */
  operational: AttentionInboxOperational;
  /** Persisted in-app notifications (existing inbox loader). */
  notifications: UserNotificationInbox | null;
  /** Unified list (deduped by deep-link overlap). */
  items: AttentionItem[];
  /** Unread alerts not already represented as Needs you rows. */
  uncoveredUnreadCount: number;
};

export type GetAttentionInboxOptions = {
  notificationLimit?: number;
  unreadOnly?: boolean;
  moduleKey?: string;
  /** Archived notifications only (the Archived filter). */
  archivedOnly?: boolean;
  /** Skip operational home when the caller only needs alerts. */
  includeOperational?: boolean;
};

/**
 * Shared Attention aggregator for dashboard + `/notifications`.
 * Composes existing Needs you + notification loaders — does not rewrite either.
 */
export async function getAttentionInbox(
  options: GetAttentionInboxOptions = {},
): Promise<AttentionInbox | null> {
  const includeOperational = options.includeOperational !== false;

  const [dashboard, notifications] = await Promise.all([
    includeOperational ? getOperationalHomeDashboard() : Promise.resolve(null),
    getUserNotifications(options.notificationLimit ?? 250, {
      ...(options.unreadOnly ? { unreadOnly: true } : {}),
      ...(options.moduleKey ? { moduleKey: options.moduleKey } : {}),
      ...(options.archivedOnly ? { archivedOnly: true } : {}),
    }),
  ]);

  if (!dashboard && !notifications) {
    return null;
  }

  const needsYou: NeedsYouResult = dashboard
    ? await getNeedsYouActions(dashboard)
    : { actions: [], categories: [], attentionTotal: 0 };

  const canSeeOps = Boolean(
    dashboard &&
      (dashboard.canApproveLeave ||
        dashboard.canViewLeave ||
        dashboard.canViewContracts ||
        dashboard.canViewAssets),
  );

  const operationalItems = needsYou.actions.map(mapNeedsYouToAttentionItem);
  const notificationItems = (notifications?.notifications ?? []).map(
    mapNotificationToAttentionItem,
  );
  const items = mergeAttentionItems(operationalItems, notificationItems);
  const coveredIds = notificationIdsCoveredByOperational(
    operationalItems,
    notificationItems,
  );

  const uncoveredUnreadCount = (notifications?.notifications ?? []).filter(
    (row) =>
      row.status === "UNREAD" && !coveredIds.has(row.notificationId),
  ).length;

  const userId = dashboard?.userId ?? notifications!.user.id;
  const userName =
    dashboard?.userName ?? notifications!.user.name;

  return {
    userId,
    userName,
    operational: {
      ...needsYou,
      canSeeOps,
    },
    notifications,
    items,
    uncoveredUnreadCount,
  };
}

export type { NeedsYouCategory, AttentionItem };
