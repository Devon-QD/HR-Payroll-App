"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { BulkBar } from "@/src/modules/communication/archive/components/bulk-bar";
import {
  deleteNotifications,
  setNotificationsArchived,
} from "@/src/modules/notifications/actions/manage-user-notifications";
import { NotificationInboxRow } from "@/src/modules/notifications/components/notification-inbox-row";
import type { UserNotificationRecord } from "@/src/modules/notifications/data/get-user-notifications";

/**
 * The notification list with "Select": archive (or unarchive) and delete
 * several at once. Delete asks first; it removes them from my list only.
 */
export function NotificationAlertList({
  rows,
  archivedView,
}: {
  rows: UserNotificationRecord[];
  archivedView: boolean;
}) {
  const router = useRouter();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [pending, start] = useTransition();
  const ids = rows.map((r) => r.notificationId);
  const chosen = ids.filter((id) => picked.has(id));

  const stop = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const finish = (result: { status: "success" | "error"; message: string }) => {
    if (result.status === "error") toast.error(result.message);
    else toast.success(result.message);
    stop();
    router.refresh();
    window.dispatchEvent(new Event("nav-counts:changed"));
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card" data-testid="notification-list">
      {selecting ? (
        <BulkBar
          count={chosen.length}
          total={ids.length}
          archivedView={archivedView}
          pending={pending}
          onSelectAll={() => setPicked(new Set(ids))}
          onCancel={stop}
          onArchive={() => start(async () => finish(await setNotificationsArchived(chosen, !archivedView)))}
          onDelete={() => start(async () => finish(await deleteNotifications(chosen)))}
          deleteTitle={`Delete ${chosen.length === 1 ? "this notification" : `${chosen.length} notifications`}?`}
          deleteDescription="They are removed from your list. Whatever they were about is not affected. This cannot be undone."
        />
      ) : (
        <div className="flex justify-end border-b border-border/70 px-2 py-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelecting(true)} data-testid="notifications-select">
            <CheckSquare />
            Select
          </Button>
        </div>
      )}
      <ul className="divide-y divide-border/70">
        {rows.map((notification) => (
          <li key={notification.recipientId}>
            <NotificationInboxRow
              notification={notification}
              archived={archivedView}
              pick={
                selecting
                  ? {
                      checked: picked.has(notification.notificationId),
                      onToggle: () =>
                        setPicked((current) => {
                          const next = new Set(current);
                          if (next.has(notification.notificationId)) next.delete(notification.notificationId);
                          else next.add(notification.notificationId);
                          return next;
                        }),
                    }
                  : null
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
