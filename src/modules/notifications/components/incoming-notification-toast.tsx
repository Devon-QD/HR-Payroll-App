"use client";

import { useRouter } from "next/navigation";
import { X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { formatModuleSourceLabel } from "@/src/lib/format";
import { notificationInboxSeenHref } from "@/src/modules/notifications/lib/notification-inbox-filters";
import {
  severityAccentClass,
  severityIconMap,
} from "@/src/modules/notifications/lib/severity-styles";
import type { AppNotification } from "@/src/types/notifications";

export function IncomingNotificationToast({
  notification,
  onOpen,
  onDismiss,
}: {
  notification: AppNotification;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const router = useRouter();
  const Icon = severityIconMap[notification.severity];
  const href =
    notification.href ?? notificationInboxSeenHref(notification.id);

  return (
    <div
      data-testid="incoming-notification-toast"
      className={cn(
        "relative flex w-[22rem] max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl p-3.5",
        UI_ELEVATION.raised,
        "rounded-xl border border-border/80 bg-popover/95 text-popover-foreground backdrop-blur-sm",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70",
          severityAccentClass[notification.severity],
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>

      <button
        type="button"
        className="min-w-0 flex-1 text-left outline-none"
        onClick={() => {
          onOpen();
          router.push(href);
        }}
      >
        <p className="truncate text-sm font-medium">{notification.title}</p>
        {notification.message ? (
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {notification.message.replaceAll("\n", " ")}
          </p>
        ) : null}
        <div className="mt-2 flex items-center gap-2">
          <Badge variant="outline" className="h-5 font-normal">
            {formatModuleSourceLabel(notification.moduleSource)}
          </Badge>
          <span className="text-xs text-muted-foreground">
            Click to open
          </span>
        </div>
      </button>

      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="shrink-0 text-muted-foreground"
        aria-label="Dismiss notification preview"
        onClick={(event) => {
          event.stopPropagation();
          onDismiss();
        }}
      >
        <X />
      </Button>
    </div>
  );
}
