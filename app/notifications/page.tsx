import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SlidersHorizontal, Smartphone } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  getAttentionInbox,
  mapNeedsYouToAttentionItem,
  mapNotificationToAttentionItem,
  notificationIdsCoveredByOperational,
} from "@/src/core/attention";
import { TodoPanel } from "@/src/modules/communication/inbox/components/todo-panel";
import { getInbox } from "@/src/modules/communication/inbox/data/get-inbox";
import { NotificationInbox } from "@/src/modules/notifications/components/notification-inbox";
import { NotificationMarkSeen } from "@/src/modules/notifications/components/notification-mark-seen";
import { getUnreadNotificationCount } from "@/src/modules/notifications/data/get-user-notifications";
import {
  notificationInboxQueryOptions,
  parseNotificationInboxSearchParams,
} from "@/src/modules/notifications/lib/notification-inbox-filters";
import {
  NOTIFICATIONS_VIEWS,
  type NotificationsView,
  parseNotificationsView,
} from "@/src/modules/notifications/lib/notifications-page";

export const metadata: Metadata = {
  title: "Notifications",
};

export const dynamic = "force-dynamic";

type NotificationsPageProps = {
  searchParams: Promise<{
    view?: string;
    // To do (the old Inbox)
    tab?: string;
    type?: string;
    item?: string;
    // Notifications
    module?: string;
    unread?: string;
    needs?: string;
    seen?: string;
    archived?: string;
  }>;
};

/**
 * Notifications: To do (approvals and reminders waiting on you — the old
 * Inbox) and Notifications (the notification list), as two tabs.
 */
export default async function NotificationsPage({ searchParams }: NotificationsPageProps) {
  const params = await searchParams;
  // A deep link to one notification opens the Notifications tab.
  const view: NotificationsView = params.seen ? "notifications" : parseNotificationsView(params.view);
  const [inbox, unreadNotifications] = await Promise.all([getInbox(), getUnreadNotificationCount()]);

  const counts: Record<NotificationsView, number> = {
    todo: inbox.counts.unread,
    notifications: unreadNotifications,
  };

  const tabs = (
    <nav aria-label="Notifications" className="flex gap-1 border-b border-border" data-testid="notifications-tabs">
      {NOTIFICATIONS_VIEWS.map((t) => {
        const active = t.id === view;
        return (
          <Link
            key={t.id}
            href={t.id === "todo" ? "/notifications" : "/notifications?view=notifications"}
            aria-current={active ? "page" : undefined}
            data-testid={`notifications-tab-${t.id}`}
            className={cn(
              "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {counts[t.id] > 0 ? (
              <Badge variant={active ? "default" : "secondary"} className="tabular-nums" data-testid={`notifications-tab-count-${t.id}`}>
                {counts[t.id] > 99 ? "99+" : counts[t.id]}
              </Badge>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <PageShell size="lg" className="gap-4 sm:gap-5">
      <PageHeader
        title="Notifications"
        description="What is waiting on you, and what happened. Approvals still happen with their usual checks."
        actions={
          <>
            <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/notifications/phone" />}>
              <Smartphone />
              On your phone
            </Button>
            <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/notifications/preferences" />}>
              <SlidersHorizontal />
              Preferences
            </Button>
          </>
        }
      />
      {tabs}
      {view === "todo" ? <TodoPanel inbox={inbox} params={params} /> : <NotificationsTab params={params} />}
    </PageShell>
  );
}

async function NotificationsTab({ params }: { params: Awaited<NotificationsPageProps["searchParams"]> }) {
  const parsed = parseNotificationInboxSearchParams(params);
  const query = notificationInboxQueryOptions(parsed);

  const attention = await getAttentionInbox({
    notificationLimit: 250,
    ...query,
    includeOperational: true,
  });
  if (!attention) notFound();

  const operationalItems = attention.operational.actions.map(mapNeedsYouToAttentionItem);
  const notificationItems = (attention.notifications?.notifications ?? []).map(mapNotificationToAttentionItem);
  const coveredNotificationIds = [...notificationIdsCoveredByOperational(operationalItems, notificationItems)];

  return (
    <>
      {parsed.seenNotificationId ? (
        <Suspense fallback={null}>
          <NotificationMarkSeen notificationId={parsed.seenNotificationId} />
        </Suspense>
      ) : null}
      <NotificationInbox attention={attention} activeFilter={parsed.activeFilter} coveredNotificationIds={coveredNotificationIds} />
    </>
  );
}
