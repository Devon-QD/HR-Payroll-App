import Link from "next/link";
import {
  Bell,
  CheckCheck,
  History,
  MailOpen,
  Trash2,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { UI_MOTION } from "@/src/config/ui-typography";
import { formatRelativeTime } from "@/src/lib/format";
import {
  clearReadNotifications,
  dismissNotification,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
} from "@/src/modules/notifications/actions/manage-user-notifications";
import type {
  UserNotificationInbox,
  UserNotificationRecord,
} from "@/src/modules/notifications/data/get-user-notifications";
import {
  severityAccentClass,
  severityIconMap,
} from "@/src/modules/notifications/lib/severity-styles";
import type { Severity } from "@/src/types/severity";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function mapSeverity(severity: string): Severity {
  switch (severity) {
    case "SUCCESS":
      return "success";
    case "WARNING":
      return "warning";
    case "ERROR":
      return "error";
    case "CRITICAL":
      return "critical";
    default:
      return "information";
  }
}

const FILTERS = [
  { key: "all", label: "All", href: "/notifications" },
  { key: "payroll", label: "Payroll", href: "/notifications?module=payroll" },
  { key: "unread", label: "Unread", href: "/notifications?unread=1" },
] as const;

function NotificationCard({
  notification,
  unread,
}: {
  notification: UserNotificationRecord;
  unread: boolean;
}) {
  const severity = mapSeverity(notification.severity);
  const Icon = severityIconMap[severity];

  return (
    <article
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-xl px-3 py-2",
        UI_ELEVATION.surface,
        unread && "border-primary/25 bg-primary/5",
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60",
          severityAccentClass[severity],
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {notification.actionUrl && !unread ? (
          <Link
            href={notification.actionUrl}
            className="truncate text-sm font-medium hover:underline"
          >
            {notification.title}
          </Link>
        ) : (
          <p className="truncate text-sm font-medium">{notification.title}</p>
        )}
        {notification.message ? (
          <p className="hidden min-w-0 truncate text-sm text-muted-foreground md:block">
            {notification.message.replaceAll("\n", " ")}
          </p>
        ) : null}
      </div>

      <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
        {unread ? <Badge variant="default">Unread</Badge> : null}
        <Badge variant="outline">{label(notification.moduleKey)}</Badge>
        <span className="w-20 truncate text-right text-xs text-muted-foreground">
          {formatRelativeTime(notification.createdAt)}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {unread ? (
          <form action={markNotificationRead}>
            <input
              type="hidden"
              name="recipientId"
              value={notification.recipientId}
            />
            <input
              type="hidden"
              name="actionUrl"
              value={notification.actionUrl ?? ""}
            />
            <Button
              type="submit"
              size="icon-sm"
              variant={notification.actionUrl ? "default" : "outline"}
              aria-label={notification.actionUrl ? "Open" : "Mark read"}
              title={notification.actionUrl ? "Open" : "Mark read"}
            >
              <MailOpen />
            </Button>
          </form>
        ) : (
          <form action={markNotificationUnread}>
            <input
              type="hidden"
              name="recipientId"
              value={notification.recipientId}
            />
            <Button
              type="submit"
              size="icon-sm"
              variant="outline"
              aria-label="Mark unread"
              title="Mark unread"
            >
              <Bell />
            </Button>
          </form>
        )}
        <form action={dismissNotification}>
          <input
            type="hidden"
            name="recipientId"
            value={notification.recipientId}
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="ghost"
            aria-label="Remove notification"
            title="Remove"
          >
            <Trash2 />
          </Button>
        </form>
      </div>
    </article>
  );
}

export function NotificationInbox({
  data,
  activeFilter = "all",
}: {
  data: UserNotificationInbox;
  activeFilter?: "all" | "payroll" | "unread";
}) {
  const unread = data.notifications.filter(
    (notification) => notification.status === "UNREAD",
  );
  const history = data.notifications.filter(
    (notification) => notification.status === "READ",
  );
  const payrollCount = data.notifications.filter(
    (notification) => notification.moduleKey === "payroll",
  ).length;

  return (
    <PageShell size="lg">
      <PageHeader
        title="Notifications"
        description={`Alerts and approvals for ${data.user.name}. Remove past items anytime to keep this list clean.`}
        icon={Bell}
        actions={
          <PageActionsEnd>
            {data.unreadCount > 0 ? (
              <form action={markAllNotificationsRead}>
                <Button type="submit" variant="outline">
                  <CheckCheck />
                  Mark all read
                </Button>
              </form>
            ) : null}
            {history.length > 0 ? (
              <form action={clearReadNotifications}>
                <Button type="submit" variant="outline">
                  <Trash2 />
                  Clear history
                </Button>
              </form>
            ) : null}
          </PageActionsEnd>
        }
      />

      <nav
        aria-label="Notification filters"
        className="flex flex-wrap gap-1"
      >
        {FILTERS.map((filter) => {
          const active = activeFilter === filter.key;
          return (
            <Link
              key={filter.key}
              href={filter.href}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm",
                UI_MOTION.control,
                active
                  ? cn(UI_MOTION.tabActive, "font-medium")
                  : UI_MOTION.tabIdle,
              )}
            >
              {filter.key === "payroll" ? (
                <Wallet className="size-3.5 shrink-0" />
              ) : null}
              {filter.label}
            </Link>
          );
        })}
      </nav>

      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="Unread"
          value={data.unreadCount}
          icon={Bell}
          tone="warning"
          emphasize
        />
        <HubMetricTile
          label="In this view"
          value={data.notifications.length}
          icon={History}
          tone="neutral"
        />
        <HubMetricTile
          label="Payroll"
          value={payrollCount}
          icon={Wallet}
          tone="info"
        />
      </HubMetricGrid>

      <section className="space-y-4">
        <SectionHeading icon={Bell}>Needs attention</SectionHeading>
        {unread.length === 0 ? (
          <HubEmptyState message="You're caught up. New alerts and approval requests will show here." />
        ) : (
          <div className="flex flex-col gap-2">
            {unread.map((notification) => (
              <NotificationCard
                key={notification.recipientId}
                notification={notification}
                unread
              />
            ))}
          </div>
        )}
      </section>

      {activeFilter !== "unread" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionHeading icon={History}>History</SectionHeading>
            {history.length > 0 ? (
              <form action={clearReadNotifications}>
                <Button type="submit" size="sm" variant="ghost">
                  <Trash2 />
                  Clear all past
                </Button>
              </form>
            ) : null}
          </div>
          {history.length === 0 ? (
            <HubPanel>
              <p className="text-sm text-muted-foreground">
                No past notifications. Read items appear here until you remove
                them.
              </p>
            </HubPanel>
          ) : (
            <div className="flex flex-col gap-2">
              {history.map((notification) => (
                <NotificationCard
                  key={notification.recipientId}
                  notification={notification}
                  unread={false}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </PageShell>
  );
}
