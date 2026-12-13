"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { HubAttentionStrip } from "@/src/components/layout/hub-ui";
import {
  attentionItemCountLabel,
  type MeOverviewAttentionItem,
} from "@/src/modules/hr/lib/me-overview-attention-items";

const ACTION_KEYS = new Set([
  "pending-acks",
  "lifecycle-tasks",
  "expiring-file",
  "vacation-forfeiture",
]);

export function MeOverviewAttention({
  items,
}: {
  items: MeOverviewAttentionItem[];
}) {
  const [open, setOpen] = useState(false);

  if (items.length === 0) {
    return null;
  }

  const hasAction = items.some((item) => ACTION_KEYS.has(item.key));
  const title = hasAction ? "Needs attention" : "At a glance";
  const countLabel = attentionItemCountLabel(items.length);
  const preview = items
    .slice(0, 3)
    .map((item) => item.label)
    .join(" · ");

  const trigger = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-medium transition-colors",
        hasAction ? "hover:bg-warning/15" : "hover:bg-muted/40",
      )}
    >
      <span>
        {title}
        <span className="font-normal opacity-90"> · {preview}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 opacity-70" aria-hidden />
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {hasAction ? (
        <HubAttentionStrip className="p-0">{trigger}</HubAttentionStrip>
      ) : (
        <div className="rounded-xl border border-border bg-card p-0 shadow-card">
          {trigger}
        </div>
      )}

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {countLabel} on your overview.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border/70 -mx-1">
          {items.map((item) => (
            <li key={item.key} className="py-2.5 first:pt-0 last:pb-0">
              <Link
                href={item.href}
                className="font-medium underline-offset-4 hover:underline"
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
              {item.detail ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {item.detail}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
