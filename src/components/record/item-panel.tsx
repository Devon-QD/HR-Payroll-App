import "@/components/ui/nx-icon-badge.css";

import type { ReactNode } from "react";
import { ExternalLink, Pencil, QrCode, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { ActivityTimeline, type TimelineEntry } from "@/src/components/record/panel-parts";

export type PanelFact = { label: string; value: ReactNode; testId?: string };

/**
 * One item beside the list, the same for equipment and supplies: what it is,
 * how it stands now, what can be done, what happened, and the rest folded away.
 */
export function ItemPanel({
  testId,
  label,
  icon,
  title,
  code,
  badges,
  closeHref,
  photo,
  facts,
  actions,
  notices,
  history,
  historyHref,
  details,
  detailsTestId,
  recordHref,
  editHref,
  labelHref,
}: {
  testId: string;
  label: string;
  icon: ReactNode;
  title: string;
  code: string;
  badges: ReactNode;
  closeHref: string;
  photo?: ReactNode;
  facts: PanelFact[];
  actions?: ReactNode;
  notices?: ReactNode;
  history: TimelineEntry[];
  /** Everything that happened, when there is more than the panel lists. */
  historyHref?: string | null;
  details: { label: string; value: ReactNode }[];
  detailsTestId?: string;
  recordHref: string;
  editHref?: string | null;
  /** Its printed label. */
  labelHref?: string | null;
}) {
  return (
    <aside className="flex flex-col rounded-xl border bg-card shadow-card xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto" aria-label={label} data-testid={testId}>
      <header className="relative flex gap-3 p-4 pr-14">
        <span className="nx-icon-badge nx-icon-badge--chip size-12 shrink-0" data-tone="default" aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-lg leading-tight font-semibold break-words text-heading">{title}</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span className="font-mono text-xs">{code}</span>
            {badges}
          </div>
        </div>
        <Link href={closeHref} scroll={false} aria-label="Close" className="absolute top-3 right-3 grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <X aria-hidden className="size-4" />
        </Link>
      </header>
      <div className="grid gap-4 px-4 pb-4">
        {photo}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-muted/50 p-3">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0" data-testid={fact.testId}>
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="text-sm font-semibold break-words text-heading">{fact.value}</dd>
            </div>
          ))}
        </dl>
        {actions}
        {notices}
        <section aria-label="History" data-testid="item-panel-history">
          <h3 className="mb-2 text-sm font-semibold text-heading">History</h3>
          <ActivityTimeline entries={history} empty="Nothing recorded yet." />
          {historyHref ? (
            <Link href={historyHref} className="mt-2 inline-flex min-h-9 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
              All of it
            </Link>
          ) : null}
        </section>
        <details className="border-t border-border pt-2" data-testid={detailsTestId}>
          <summary className="flex min-h-9 cursor-pointer items-center text-sm font-medium text-heading">More details</summary>
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 pt-1 text-sm">
            {details.map((row) => (
              <div key={row.label} className="contents">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="min-w-0 break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </details>
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Button size="sm" variant="outline" className="min-h-9 flex-1" nativeButton={false} render={<Link href={recordHref} />}>
            <ExternalLink aria-hidden />
            Open record
          </Button>
          {labelHref ? (
            <Button size="sm" variant="outline" className="min-h-9" nativeButton={false} render={<Link href={labelHref} target="_blank" rel="noopener" />}>
              <QrCode aria-hidden />
              QR label
            </Button>
          ) : null}
          {editHref ? (
            <Button size="icon-sm" variant="ghost" className="size-9" aria-label={`Edit ${title}`} nativeButton={false} render={<Link href={editHref} />}>
              <Pencil aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
