"use client";

import Link from "next/link";
import { BellIcon, ChevronRight, ListTodo } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBellTodo } from "@/src/modules/communication/nav-counts/use-nav-counts";
import { NotificationItem } from "@/src/modules/notifications/components/notification-item";
import { useNotifications } from "@/src/modules/notifications/context/notification-provider";

export function NotificationBell() {
  const {
    notifications,
    unreadCount,
    isLoading,
    refresh,
    markAsRead,
    markAllAsRead,
  } = useNotifications();
  // The Inbox's count lives here now: To do items waiting on you (each counted
  // once — items a notification already announces are not added again).
  const { todo, extra } = useBellTodo();
  const total = unreadCount + extra;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) {
          void refresh();
        }
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="icon"
            className="relative size-10 shrink-0 border-border bg-canvas text-foreground shadow-none hover:border-border-strong hover:bg-card"
            data-testid="notification-bell"
            aria-label={
              total > 0
                ? `Notifications, ${unreadCount} unread${todo > 0 ? `, ${todo} to do` : ""}`
                : "Notifications"
            }
          />
        }
      >
        <BellIcon className="size-5" aria-hidden />
        {total > 0 && (
          // Sits on the button's corner (inside the header, never clipped).
          <span
            className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] leading-none font-semibold text-destructive-foreground tabular-nums ring-2 ring-card"
            data-testid="notification-bell-count"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(24rem,calc(100vw-1rem))] p-0"
      >
        <DropdownMenuGroup className="flex items-center justify-between gap-2 px-3 py-2.5">
          <DropdownMenuLabel className="p-0 text-sm font-semibold text-foreground">
            Notifications
          </DropdownMenuLabel>
          {total > 0 && (
            <DropdownMenuItem
              closeOnClick={false}
              className="h-auto cursor-pointer rounded-md p-0 text-xs text-muted-foreground focus:bg-transparent focus:text-foreground data-highlighted:bg-transparent"
              onClick={() => {
                void markAllAsRead();
              }}
            >
              Mark all as read
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="my-0" />
        <DropdownMenuItem
          className="cursor-pointer gap-3 rounded-none px-3 py-2.5 focus:bg-tint data-highlighted:bg-tint"
          nativeButton={false}
          render={<Link href="/notifications" className="flex w-full items-center outline-none" data-testid="bell-todo" />}
        >
          <ListTodo className="size-4 text-primary" aria-hidden />
          <span className="flex-1 text-sm font-medium">To do</span>
          {todo > 0 ? (
            <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums" data-testid="bell-todo-count">
              {todo > 99 ? "99+" : todo}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">All caught up</span>
          )}
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-0" />
        <div className="max-h-96 overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              {isLoading
                ? "Loading notifications…"
                : "No recent notifications"}
            </p>
          ) : (
            notifications.map((notification) => {
              const href = notification.href;

              return (
                <DropdownMenuItem
                  key={notification.id}
                  className="cursor-pointer rounded-lg p-0 focus:bg-tint data-highlighted:bg-tint"
                  closeOnClick={Boolean(href)}
                  nativeButton={!href}
                  render={
                    href ? (
                      <Link href={href} className="block w-full outline-none" />
                    ) : undefined
                  }
                  onClick={() => {
                    if (!notification.read) {
                      void markAsRead(notification.id);
                    }
                  }}
                >
                  <NotificationItem
                    notification={notification}
                    interactive={false}
                  />
                </DropdownMenuItem>
              );
            })
          )}
        </div>
        <DropdownMenuSeparator className="my-0" />
        <DropdownMenuItem
          className="cursor-pointer justify-center rounded-lg px-2 py-2.5 text-xs font-medium text-muted-foreground focus:bg-transparent focus:text-foreground data-highlighted:bg-transparent"
          nativeButton={false}
          render={
            <Link
              href="/notifications?view=notifications"
              className="block w-full text-center outline-none"
            />
          }
        >
          View all
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
