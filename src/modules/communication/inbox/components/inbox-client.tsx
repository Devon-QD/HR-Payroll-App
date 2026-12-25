"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { markInboxItemRead, setInboxItemDone } from "@/src/modules/communication/inbox/actions/inbox-actions";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";

/** Opening an item marks it read (once) and refreshes the sidebar badge. */
export function InboxMarkRead({ itemKey, unread }: { itemKey: string; unread: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!unread) return;
    let cancelled = false;
    markInboxItemRead(itemKey)
      .then(() => {
        if (cancelled) return;
        notifyInboxChanged();
        router.refresh();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [itemKey, unread, router]);
  return null;
}

/** Reminders only: tick off / put back. */
export function InboxDoneToggle({ itemKey, done, quiet = false }: { itemKey: string; done: boolean; /** Beside a decision, which is the main button. */ quiet?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={quiet ? "ghost" : done ? "outline" : "default"}
      size={quiet ? "sm" : "default"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await setInboxItemDone(itemKey, !done);
          if (result.status === "error") toast.error(result.message);
          else toast.success(result.message);
          notifyInboxChanged();
          router.refresh();
        })
      }
    >
      {done ? <RotateCcw /> : <CheckCheck />}
      {done ? "Move back to To do" : "Mark done"}
    </Button>
  );
}

/**
 * The inbox page knows the exact unread count after every render (including
 * right after an approval in the detail pane): hand it to the sidebar badge.
 */
export function InboxBadgeSync({ unread }: { unread: number }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("inbox:count", { detail: unread }));
  }, [unread]);
  return null;
}
