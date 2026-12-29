import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { ASSET_DETAIL_TARGET_LABELS, type AssetDetailTarget } from "@/src/modules/assets/lib/asset-detail-sections";
import type { AttentionItem, AttentionTone } from "@/src/modules/assets/lib/asset-overview";

export type NowFact = { key: string; label: string; value: ReactNode; detail?: ReactNode; bad?: boolean; /** The part of the page with the rest of it. */ more?: AssetDetailTarget };

const DOT: Record<AttentionTone, string> = {
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-muted-foreground/50",
};

/** First on an asset's page: who has it, where it is, how it is, and what still needs doing. */
export function AssetNowCard({ facts, attention, editHref, onOpen, footer }: { facts: NowFact[]; attention: AttentionItem[]; editHref: string | null; onOpen: ((target: AssetDetailTarget) => void) | null; footer?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby="asset-now-title" data-testid="asset-summary">
      <h2 id="asset-now-title" className="sr-only">
        Where it is now
      </h2>
      <dl className="grid gap-px bg-border/70 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.key} className="min-w-0 bg-card px-4 py-3" data-testid={`asset-stat-${fact.key}`}>
            <dt className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              {fact.label}
              {fact.more && onOpen ? (
                <button type="button" onClick={() => onOpen(fact.more!)} className="-my-1 py-1 text-primary underline-offset-2 hover:underline" aria-label={`${ASSET_DETAIL_TARGET_LABELS[fact.more]}: open`}>
                  {ASSET_DETAIL_TARGET_LABELS[fact.more]}
                </button>
              ) : null}
            </dt>
            <dd className="mt-1">
              <div className={cn("text-base leading-snug font-semibold break-words", fact.bad ? "text-destructive" : "text-foreground")}>{fact.value}</div>
              {fact.detail ? <div className="mt-0.5 text-xs text-muted-foreground">{fact.detail}</div> : null}
            </dd>
          </div>
        ))}
      </dl>
      {attention.length > 0 ? (
        <div className="border-t border-border px-4 py-3" data-testid="asset-attention">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-warning-ink" aria-hidden />
              Needs doing
            </h3>
            {editHref ? (
              <Link href={editHref} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
                Fill in what is missing
              </Link>
            ) : null}
          </div>
          <ul className="divide-y divide-border/60 text-sm">
            {attention.map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-3 py-1.5">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={cn("size-2 shrink-0 rounded-full", DOT[item.tone])} aria-hidden />
                  <span>{item.label}</span>
                </span>
                {item.section && onOpen ? (
                  <button type="button" className="inline-flex shrink-0 items-center gap-0.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => onOpen(item.section!)}>
                    {ASSET_DETAIL_TARGET_LABELS[item.section]}
                    <ChevronRight className="size-3" aria-hidden />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {footer ? <div className="px-4 pb-3">{footer}</div> : null}
    </section>
  );
}

/** A part most people do not need every day: closed until asked for, or opened by a link to it. */
export function AssetFold({ title, count = 0, open, onOpenChange, testId, children }: { title: string; count?: number; open?: boolean; onOpenChange?: (open: boolean) => void; testId?: string; children: ReactNode }) {
  return (
    <details className="rounded-2xl border bg-card px-4 py-3" open={open} onToggle={onOpenChange ? (event) => onOpenChange(event.currentTarget.open) : undefined} data-testid={testId}>
      <summary className="cursor-pointer text-sm font-medium">{count > 0 ? `${title} (${count})` : title}</summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}
