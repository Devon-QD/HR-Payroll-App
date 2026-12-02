import { Archive, Inbox } from "lucide-react";
import Link from "next/link";
import { cookies } from "next/headers";

import { cn } from "@/lib/utils";
import "@/components/ui/nx-icon-badge.css";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import {
  DASHBOARD_DISMISS_COOKIE,
  parseDashboardDismissals,
} from "@/src/core/dashboard/dashboard-dismissals";
import { NeedsYouStream } from "@/src/core/dashboard/needs-you-stream";
import type { AttentionInbox } from "@/src/core/attention";
import { formatModuleSourceLabel } from "@/src/lib/format";
import { NotificationInboxActions } from "@/src/modules/notifications/components/notification-inbox-actions";
import { NotificationAlertList } from "@/src/modules/notifications/components/notification-alert-list";
import type { UserNotificationRecord } from "@/src/modules/notifications/data/get-user-notifications";
import {
  notificationInboxFilterHref,
  type NotificationInboxFilter,
} from "@/src/modules/notifications/lib/notification-inbox-filters";

export type { NotificationInboxFilter };

type FilterChip = {
  key: string;
  label: string;
  href: string;
  active: boolean;
};

function buildFilters(
  active: NotificationInboxFilter,
  modules: string[],
): FilterChip[] {
  const chips: FilterChip[] = [
    {
      key: "all",
      label: "All",
      href: notificationInboxFilterHref({ kind: "all" }),
      active: active.kind === "all",
    },
    {
      key: "needs-you",
      label: "Needs you",
      href: notificationInboxFilterHref({ kind: "needs-you" }),
      active: active.kind === "needs-you",
    },
    {
      key: "unread",
      label: "Unread",
      href: notificationInboxFilterHref({ kind: "unread" }),
      active: active.kind === "unread",
    },
  ];

  chips.push({
    key: "archived",
    label: "Archived",
    href: notificationInboxFilterHref({ kind: "archived" }),
    active: active.kind === "archived",
  });

  for (const moduleKey of modules) {
    chips.push({
      key: `module:${moduleKey}`,
      label: formatModuleSourceLabel(moduleKey),
      href: notificationInboxFilterHref({ kind: "module", moduleKey }),
      active: active.kind === "module" && active.moduleKey === moduleKey,
    });
  }

  return chips;
}

function emptyCopy(active: NotificationInboxFilter): {
  title: string;
  message: string;
} {
  if (active.kind === "needs-you") {
    return {
      title: "Nothing needs you",
      message:
        "Operational queues are clear. Alerts still land under All or Unread.",
    };
  }
  if (active.kind === "unread") {
    return {
      title: "All caught up",
      message: "No unread notifications. New alerts will land here.",
    };
  }
  if (active.kind === "archived") {
    return {
      title: "Nothing archived",
      message: "Archive notifications you want to keep out of the way. They wait here.",
    };
  }
  if (active.kind === "module") {
    const label = formatModuleSourceLabel(active.moduleKey);
    return {
      title: `No ${label} items`,
      message: `Nothing in ${label} right now. Try All or Needs you.`,
    };
  }
  return {
    title: "Inbox clear",
    message: "You're caught up. Needs you and alerts will show here.",
  };
}

async function readInitialDismissedIds(userId: string): Promise<string[]> {
  const cookieStore = await cookies();
  const dismissCookieRaw = cookieStore.get(DASHBOARD_DISMISS_COOKIE)?.value;
  let dismissCookieValue: string | null = null;
  if (dismissCookieRaw) {
    try {
      dismissCookieValue = decodeURIComponent(dismissCookieRaw);
    } catch {
      dismissCookieValue = dismissCookieRaw;
    }
  }
  return parseDashboardDismissals(dismissCookieValue, userId);
}

export async function NotificationInbox({
  attention,
  activeFilter = { kind: "all" },
  coveredNotificationIds = [],
}: {
  attention: AttentionInbox;
  activeFilter?: NotificationInboxFilter;
  /** Notification ids whose deep links already appear in Needs you. */
  coveredNotificationIds?: string[];
}) {
  const data = attention.notifications;
  const modules = data?.modules ?? [];
  const filters = buildFilters(activeFilter, modules);
  const empty = emptyCopy(activeFilter);
  const showOperational =
    activeFilter.kind === "all" || activeFilter.kind === "needs-you";
  const archivedView = activeFilter.kind === "archived";
  const showAlerts = activeFilter.kind !== "needs-you";

  const covered = new Set(coveredNotificationIds);
  const alertRows: UserNotificationRecord[] = (data?.notifications ?? []).filter(
    (row) =>
      activeFilter.kind === "all" ? !covered.has(row.notificationId) : true,
  );

  const unreadCount = data?.unreadCount ?? 0;
  const operationalCount = attention.operational.attentionTotal;
  const descriptionParts: string[] = [];
  if (operationalCount > 0) {
    descriptionParts.push(
      `${operationalCount} need${operationalCount === 1 ? "s" : ""} you`,
    );
  }
  if (unreadCount > 0) {
    descriptionParts.push(`${unreadCount} unread`);
  }
  const description =
    descriptionParts.length > 0
      ? `${descriptionParts.join(" · ")} · ${attention.userName}`
      : `Notifications for ${attention.userName}`;

  const initialDismissedIds = await readInitialDismissedIds(attention.userId);
  const hasOperationalAttention = attention.operational.attentionTotal > 0;

  return (
    <div className="flex flex-col gap-4" data-testid="notifications-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{description}</p>
        {data ? (
          <NotificationInboxActions
            unreadCount={data.unreadCount}
            historyCount={data.readCount}
          />
        ) : null}
      </div>

      <nav
        aria-label="Inbox filters"
        className="inline-flex max-w-full flex-wrap rounded-xl border border-border bg-card"
      >
        {filters.map((filter, index) => (
          <Link
            key={filter.key}
            href={filter.href}
            aria-current={filter.active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center px-3 py-2 text-sm xl:min-h-0 xl:py-1.5",
              UI_MOTION.interactive,
              index > 0 && "border-l border-border",
              filter.active
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            {filter.label}
          </Link>
        ))}
      </nav>

      {showOperational ? (
        <section
          aria-label="Needs you"
          className="nx-attention-inbox-panel rounded-xl border border-border bg-card/80 px-3 py-3 sm:px-4 sm:py-3.5"
        >
          <NeedsYouStream
            actions={attention.operational.actions}
            userId={attention.userId}
            initialDismissedIds={initialDismissedIds}
            canSeeOps={attention.operational.canSeeOps}
            hasOperationalAttention={hasOperationalAttention}
            className="mt-0"
          />
        </section>
      ) : null}

      {showAlerts ? (
        <section aria-label="Alerts" className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={UI_TYPOGRAPHY.sectionHeading}>Alerts</h2>
            <p className="text-xs tabular-nums text-muted-foreground">
              {alertRows.length} in view
              {unreadCount > 0 ? ` · ${unreadCount} unread` : null}
            </p>
          </div>

          {alertRows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/80 px-4 py-12">
              <span className="nx-icon-badge size-10" data-tone="neutral">
                {archivedView ? <Archive className="size-4" aria-hidden /> : <Inbox className="size-4" aria-hidden />}
              </span>
              <div className="space-y-1 text-center">
                <p className="text-sm font-medium text-foreground">
                  {activeFilter.kind === "all" &&
                  attention.operational.actions.length > 0
                    ? "No extra alerts"
                    : empty.title}
                </p>
                <HubEmptyState
                  message={
                    activeFilter.kind === "all" &&
                    attention.operational.actions.length > 0
                      ? "Live work is listed under Needs you above. New alerts will appear here."
                      : empty.message
                  }
                  className="border-0 px-0 py-0"
                />
              </div>
            </div>
          ) : (
            <NotificationAlertList rows={alertRows} archivedView={archivedView} />
          )}
        </section>
      ) : null}
    </div>
  );
}
