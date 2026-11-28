"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HubAttentionStrip } from "@/src/components/layout/hub-ui";
import { ProgressFill } from "@/src/components/progress-fill";
import { attentionItemCountLabel } from "@/src/modules/hr/components/employee-overview-attention-items";
import {
  EMPLOYEE_FILE_ATTENTION_PREVIEW_LIMIT,
  type EmployeeFileAttentionItem,
  type EmployeeFileAttentionSummary,
} from "@/src/modules/hr/lib/employee-file-attention";

type Completeness = {
  completeCount: number;
  totalCount: number;
  percentComplete: number;
  isComplete: boolean;
};

export function EmployeeFileStatusBand({
  attention,
  completeness,
}: {
  attention: EmployeeFileAttentionSummary;
  completeness: Completeness | null;
}) {
  const [open, setOpen] = useState(false);
  const tone = completeness
    ? completeness.isComplete
      ? "success"
      : completeness.percentComplete < 50
        ? "danger"
        : "warning"
    : "default";

  return (
    <div className="space-y-3">
      {attention.isQuiet ? (
        <p className="text-sm text-muted-foreground">
          File complete · nothing to review.
        </p>
      ) : (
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
                <span className="font-normal opacity-90">
                  {" "}
                  · {attention.stripParts.join(" · ")}
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 opacity-70"
                aria-hidden
              />
            </button>
          </HubAttentionStrip>

          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Needs attention</DialogTitle>
              <DialogDescription>
                {attentionItemCountLabel(attention.items.length)} on this
                employee file.
              </DialogDescription>
            </DialogHeader>
            <AttentionItemList
              items={attention.items}
              onNavigate={() => setOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {completeness ? (
        <ProgressFill
          value={completeness.percentComplete}
          tone={tone}
          label={`${completeness.completeCount} of ${completeness.totalCount} required`}
        />
      ) : null}
    </div>
  );
}

export function EmployeeFileAttentionList({
  items,
}: {
  items: EmployeeFileAttentionItem[];
}) {
  const [showAll, setShowAll] = useState(false);

  if (items.length === 0) {
    return null;
  }

  const visible = showAll
    ? items
    : items.slice(0, EMPLOYEE_FILE_ATTENTION_PREVIEW_LIMIT);
  const hiddenCount = items.length - visible.length;

  return (
    <section id="needs-attention" className="scroll-mt-24 space-y-3">
      <h2 className="text-sm font-semibold tracking-wide uppercase">
        Needs attention
      </h2>
      <AttentionItemList items={visible} />
      {hiddenCount > 0 && !showAll ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowAll(true)}
        >
          Show all ({items.length})
        </Button>
      ) : null}
    </section>
  );
}

function AttentionItemList({
  items,
  onNavigate,
}: {
  items: EmployeeFileAttentionItem[];
  onNavigate?: () => void;
}) {
  return (
    <ul className="divide-y divide-border/70">
      {items.map((item) => (
        <li key={item.key} className="py-2.5 first:pt-0 last:pb-0">
          <Link
            href={item.href}
            className="font-medium underline-offset-4 hover:underline"
            onClick={onNavigate}
          >
            {item.label}
          </Link>
          {item.detail ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
