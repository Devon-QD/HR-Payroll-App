"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { markNotificationReadById } from "@/src/modules/notifications/actions/manage-user-notifications";

type NotificationMarkSeenProps = {
  /** Notification id to mark READ on mount (deep-link `?seen=`). */
  notificationId: string;
};

/**
 * Marks a notification read when the inbox is opened via a deep link
 * (`/notifications?seen=<notificationId>`), then strips `seen` from the URL.
 */
export function NotificationMarkSeen({
  notificationId,
}: NotificationMarkSeenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const ranForId = useRef<string | null>(null);

  useEffect(() => {
    const id = notificationId.trim();
    if (!id || ranForId.current === id) {
      return;
    }

    ranForId.current = id;
    let cancelled = false;

    void (async () => {
      try {
        await markNotificationReadById(id);
      } catch (error) {
        console.error("Failed to mark notification seen:", error);
        ranForId.current = null;
        return;
      }

      if (cancelled) {
        return;
      }

      const next = new URLSearchParams(searchParams.toString());
      if (!next.has("seen")) {
        router.refresh();
        return;
      }

      next.delete("seen");
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
      router.refresh();
    })();

    return () => {
      cancelled = true;
    };
  }, [notificationId, pathname, router, searchParams]);

  return null;
}
