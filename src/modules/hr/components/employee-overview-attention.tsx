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
import { HubAttentionStrip } from "@/src/components/layout/hub-ui";
import {
  attentionItemCountLabel,
  type EmployeeOverviewAttentionItem,
} from "@/src/modules/hr/components/employee-overview-attention-items";

export function EmployeeOverviewAttention({
  items,
}: {
  items: EmployeeOverviewAttentionItem[];
}) {
  const [open, setOpen] = useState(false);

  if (items.length === 0) {
    return null;
  }

  const countLabel = attentionItemCountLabel(items.length);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <HubAttentionStrip className="p-0">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-medium transition-colors hover:bg-warning/15"
        >
          <span>
            Needs attention
            <span className="font-normal opacity-90"> · {countLabel}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 opacity-70" aria-hidden />
        </button>
      </HubAttentionStrip>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Needs attention</DialogTitle>
          <DialogDescription>
            {countLabel} to review on this employee overview.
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
