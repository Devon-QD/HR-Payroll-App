"use client";

import { Badge } from "@/components/ui/badge";
import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { UI_MOTION } from "@/src/config/ui-typography";
import { formatModuleSourceLabel, formatRelativeTime } from "@/src/lib/format";
import type { UserNotificationRecord } from "@/src/modules/notifications/data/get-user-notifications";
import { useNotificationInboxMutations } from "@/src/modules/notifications/hooks/use-notification-inbox-mutations";
import {
  severityBadgeTone,
  severityIconMap,
} from "@/src/modules/notifications/lib/severity-styles";
import type { Severity } from "@/src/types/severity";
import { RowCheck } from "@/src/modules/communication/archive/components/bulk-bar";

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

type NotificationInboxRowProps = {
  notification: UserNotificationRecord;
  /** Shown under Archived (the menu offers Unarchive). */
  archived?: boolean;
  /** While picking several: the row toggles its tick instead of opening. */
  pick?: { checked: boolean; onToggle: () => void } | null;
};

/**
 * Visual inbox row — mutations come from sibling-owned hook.
 * Hierarchy: frost severity badge · title/body · category · time · unread · ⋮
 */
export function NotificationInboxRow({
  notification,
  archived = false,
  pick = null,
}: NotificationInboxRowProps) {
  const {
    pending,
    markRead,
    markUnread,
    dismiss,
    archive,
    openAndMarkSeen,
    safeInternalUrl,
  } = useNotificationInboxMutations();

  const unread = notification.status === "UNREAD";
  const severity = mapSeverity(notification.severity);
  const Icon = severityIconMap[severity];
  const href = safeInternalUrl(notification.actionUrl);
  const body = notification.message?.replaceAll("\n", " ").trim() || null;
  const notificationId = notification.notificationId;

  const items: OverflowMenuItem[] = [];

  if (unread) {
    items.push({
      key: "mark-read",
      label: pending ? "Updating…" : "Mark read",
      disabled: pending,
      onSelect: () => {
        markRead(notificationId);
      },
    });
  } else {
    items.push({
      key: "mark-unread",
      label: pending ? "Updating…" : "Mark unread",
      disabled: pending,
      onSelect: () => {
        markUnread(notificationId);
      },
    });
  }

  if (href) {
    items.push({
      key: "open",
      label: "Open",
      disabled: pending,
      onSelect: () => {
        openAndMarkSeen(notificationId, href, { unread });
      },
    });
  }

  items.push({
    key: archived ? "unarchive" : "archive",
    label: archived ? "Unarchive" : "Archive",
    disabled: pending,
    separatorBefore: true,
    onSelect: () => {
      archive(notificationId, !archived);
    },
  });

  items.push({
    key: "remove",
    label: pending ? "Deleting…" : "Delete",
    disabled: pending,
    destructive: true,
    onSelect: () => {
      dismiss(notificationId);
    },
  });

  return (
    <article
      className={cn(
        "group/row relative flex items-start gap-3 px-3 py-2.5 sm:px-3.5",
        UI_MOTION.interactive,
        unread
          ? "bg-info/[0.07] hover:bg-info/[0.11]"
          : "hover:bg-muted/35",
        pending && "opacity-70",
      )}
    >
      {unread ? (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-0.5 bg-info"
        />
      ) : null}

      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          if (pick) pick.onToggle();
          else openAndMarkSeen(notificationId, href, { unread });
        }}
        disabled={pending}
        role={pick ? "checkbox" : undefined}
        aria-checked={pick ? pick.checked : undefined}
        data-testid="notification-row"
        data-notification-id={notificationId}
        aria-label={
          pick
            ? `Select ${notification.title}`
            : href
            ? `Open ${notification.title}`
            : unread
              ? `Mark ${notification.title} read`
              : notification.title
        }
      >
        {pick ? <RowCheck checked={pick.checked} /> : null}
        <span
          className="nx-icon-badge mt-0.5 size-8"
          data-tone={severityBadgeTone[severity]}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-start justify-between gap-3">
            <span
              className={cn(
                "min-w-0 text-sm leading-snug",
                unread ? "font-semibold text-foreground" : "font-medium",
              )}
            >
              {notification.title}
            </span>
            <span className="flex shrink-0 items-center gap-2 pt-0.5">
              {unread ? (
                <span
                  aria-label="Unread"
                  className="size-1.5 shrink-0 bg-info"
                />
              ) : null}
              <time
                dateTime={notification.createdAt}
                className="hidden w-[4.75rem] text-right text-xs tabular-nums text-muted-foreground sm:block"
              >
                {formatRelativeTime(notification.createdAt)}
              </time>
            </span>
          </span>

          {body ? (
            <span className="mt-0.5 line-clamp-2 block text-sm leading-snug text-muted-foreground">
              {body}
            </span>
          ) : null}

          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Badge
              variant="outline"
              className="h-5 px-2 font-normal"
            >
              {formatModuleSourceLabel(notification.moduleKey)}
            </Badge>
            <time dateTime={notification.createdAt} className="sm:hidden">
              {formatRelativeTime(notification.createdAt)}
            </time>
            {href ? (
              <span className="font-medium text-primary/85 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100">
                Open →
              </span>
            ) : null}
          </span>
        </span>
      </button>

      <div
        className="shrink-0 self-center opacity-100 sm:opacity-0 sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <OverflowMenu
          label={`Actions for ${notification.title}`}
          items={items}
        />
      </div>
    </article>
  );
}
