import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  mapNeedsYouToAttentionItem,
  mapNotificationToAttentionItem,
  notificationIdsCoveredByOperational,
  getAttentionInbox,
} from "@/src/core/attention";
import { NotificationInbox } from "@/src/modules/notifications/components/notification-inbox";
import { NotificationMarkSeen } from "@/src/modules/notifications/components/notification-mark-seen";
import {
  notificationInboxQueryOptions,
  parseNotificationInboxSearchParams,
} from "@/src/modules/notifications/lib/notification-inbox-filters";

export const metadata: Metadata = {
  title: "Action inbox",
};

export const dynamic = "force-dynamic";

type NotificationsPageProps = {
  searchParams: Promise<{
    module?: string;
    unread?: string;
    needs?: string;
    seen?: string;
  }>;
};

export default async function NotificationsPage({
  searchParams,
}: NotificationsPageProps) {
  const params = await searchParams;
  const parsed = parseNotificationInboxSearchParams(params);
  const query = notificationInboxQueryOptions(parsed);

  const attention = await getAttentionInbox({
    notificationLimit: 250,
    ...query,
    // Needs-you filter still loads alerts metadata lightly via include;
    // operational is always composed for the shared Attention model.
    includeOperational: true,
  });

  if (!attention) {
    notFound();
  }

  const operationalItems = attention.operational.actions.map(
    mapNeedsYouToAttentionItem,
  );
  const notificationItems = (attention.notifications?.notifications ?? []).map(
    mapNotificationToAttentionItem,
  );
  const coveredNotificationIds = [
    ...notificationIdsCoveredByOperational(
      operationalItems,
      notificationItems,
    ),
  ];

  return (
    <>
      {parsed.seenNotificationId ? (
        <Suspense fallback={null}>
          <NotificationMarkSeen notificationId={parsed.seenNotificationId} />
        </Suspense>
      ) : null}
      <NotificationInbox
        attention={attention}
        activeFilter={parsed.activeFilter}
        coveredNotificationIds={coveredNotificationIds}
      />
    </>
  );
}
