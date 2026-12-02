"use client";

import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  clearReadNotifications,
  dismissNotification,
  setNotificationsArchived,
  markAllNotificationsRead,
  markNotificationReadById,
  markNotificationUnread,
} from "@/src/modules/notifications/actions/manage-user-notifications";

function asFormData(notificationId: string): FormData {
  const formData = new FormData();
  // Server actions historically read `recipientId` but the value is notificationId.
  formData.set("recipientId", notificationId);
  return formData;
}

function safeInternalUrl(value: string | null | undefined): string | null {
  return safeRedirectPath(value, "") || null;
}

/**
 * Client mutations for the notifications inbox / OverflowMenu.
 * Layout components keep chrome; this owns toast + pending + server actions.
 */
export function useNotificationInboxMutations() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run = useCallback(
    (work: () => Promise<void>, errorMessage: string) => {
      startTransition(async () => {
        try {
          await work();
          router.refresh();
        } catch (error) {
          console.error(error);
          toast.error(errorMessage);
        }
      });
    },
    [router],
  );

  const markAllRead = useCallback(() => {
    run(async () => {
      await markAllNotificationsRead();
    }, "Could not mark notifications as read.");
  }, [run]);

  const clearHistory = useCallback(() => {
    run(async () => {
      await clearReadNotifications();
    }, "Could not clear notification history.");
  }, [run]);

  const markRead = useCallback(
    (notificationId: string) => {
      run(async () => {
        await markNotificationReadById(notificationId);
      }, "Could not mark as read.");
    },
    [run],
  );

  const markUnread = useCallback(
    (notificationId: string) => {
      run(async () => {
        await markNotificationUnread(asFormData(notificationId));
      }, "Could not mark as unread.");
    },
    [run],
  );

  const dismiss = useCallback(
    (notificationId: string) => {
      run(async () => {
        await dismissNotification(asFormData(notificationId));
      }, "Could not remove notification.");
    },
    [run],
  );

  const archive = useCallback(
    (notificationId: string, archived: boolean) => {
      run(async () => {
        const result = await setNotificationsArchived([notificationId], archived);
        if (result.status === "error") throw new Error(result.message);
        toast.success(archived ? "Archived." : "Moved back to Notifications.");
      }, archived ? "Could not archive." : "Could not unarchive.");
    },
    [run],
  );

  /**
   * Deep-link open: mark seen when `unread`, then navigate when a safe URL exists.
   * When there is no URL, marks read (if unread) and refreshes the inbox.
   */
  const openAndMarkSeen = useCallback(
    (
      notificationId: string,
      actionUrl?: string | null,
      options?: { unread?: boolean },
    ) => {
      const href = safeInternalUrl(actionUrl);
      const shouldMark = Boolean(options?.unread);

      startTransition(async () => {
        try {
          if (shouldMark) {
            await markNotificationReadById(notificationId);
          }
          if (href) {
            router.push(href);
            return;
          }
          router.refresh();
        } catch (error) {
          console.error(error);
          toast.error(
            href ? "Could not open notification." : "Could not update notification.",
          );
        }
      });
    },
    [router],
  );

  return {
    pending,
    markAllRead,
    clearHistory,
    markRead,
    markUnread,
    dismiss,
    archive,
    openAndMarkSeen,
    safeInternalUrl,
  };
}
