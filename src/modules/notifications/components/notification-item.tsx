"use client";

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatModuleSourceLabel, formatRelativeTime } from "@/src/lib/format";
import {
  severityAccentClass,
  severityIconMap,
} from "@/src/modules/notifications/lib/severity-styles";
import type { AppNotification } from "@/src/types/notifications";

type NotificationItemProps = {
  notification: AppNotification;
  onSelect?: (notification: AppNotification) => void;
  /** When false, renders preview content only (parent handles interaction). */
  interactive?: boolean;
};

export function NotificationItem({
  notification,
  onSelect,
  interactive = true,
}: NotificationItemProps) {
  const Icon = severityIconMap[notification.severity];
  const content = (
    <div
      data-testid="bell-notification"
      data-unread={notification.read ? "false" : "true"}
      className={cn(
        "flex min-h-11 items-center gap-3 px-3 py-2 transition-colors",
        !notification.read && "bg-info/10",
        interactive && notification.href && "hover:bg-muted/70",
      )}
    >
      <div
        className={cn(
          "shrink-0",
          severityAccentClass[notification.severity],
        )}
      >
        <Icon className="size-4" />
      </div>
      <p
        className={cn(
          "min-w-0 flex-1 truncate text-sm leading-snug",
          notification.read ? "font-normal" : "font-semibold",
        )}
      >
        {notification.title}
        {notification.message ? (
          <span className="font-normal text-muted-foreground">
            {" · "}
            {notification.message.replaceAll("\n", " ")}
          </span>
        ) : null}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        {!notification.read ? (
          <span
            aria-label="Unread"
            className="size-1.5 rounded-full bg-info"
          />
        ) : null}
        <Badge variant="outline" className="h-5 rounded-md font-normal">
          {formatModuleSourceLabel(notification.moduleSource)}
        </Badge>
        <span className="w-16 truncate text-right text-xs text-muted-foreground">
          {formatRelativeTime(notification.createdAt)}
        </span>
      </div>
    </div>
  );

  if (!interactive) {
    return content;
  }

  if (notification.href) {
    return (
      <Link
        href={notification.href}
        className="block outline-none focus-visible:bg-muted/70"
        onClick={() => onSelect?.(notification)}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className="block w-full text-left outline-none focus-visible:bg-muted/70"
      onClick={() => onSelect?.(notification)}
    >
      {content}
    </button>
  );
}
