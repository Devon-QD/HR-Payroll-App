"use client";

import { CheckCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { useNotificationInboxMutations } from "@/src/modules/notifications/hooks/use-notification-inbox-mutations";

type NotificationInboxActionsProps = {
  unreadCount: number;
  historyCount: number;
};

/**
 * Header actions: ≤1 primary (Mark all read) + ⋮ for Clear history.
 */
export function NotificationInboxActions({
  unreadCount,
  historyCount,
}: NotificationInboxActionsProps) {
  const { pending, markAllRead, clearHistory } =
    useNotificationInboxMutations();

  const overflowItems: OverflowMenuItem[] = [];

  if (historyCount > 0) {
    overflowItems.push({
      key: "clear-history",
      label: pending ? "Clearing…" : "Clear history",
      disabled: pending,
      destructive: true,
      onSelect: clearHistory,
    });
  }

  if (unreadCount === 0 && overflowItems.length === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-1.5">
      {unreadCount > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={markAllRead}
        >
          <CheckCheck />
          {pending ? "Updating…" : "Mark all read"}
        </Button>
      ) : null}
      {overflowItems.length > 0 ? (
        <OverflowMenu label="Notification actions" items={overflowItems} />
      ) : null}
    </div>
  );
}
