"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useListReturnContext } from "@/src/components/app/collection/list-context";

import "./record.css";

export type RecordTab = {
  id: string;
  href: string;
  label: string;
  current: boolean;
};

export type RecordChipTone = "success" | "warning" | "danger" | "neutral";

export type RecordChip = {
  label: string;
  tone?: RecordChipTone;
};

/** One status pill on the band. A dot shows for toned chips. */
export function RecordBandChip({ label, tone = "neutral" }: RecordChip) {
  return (
    <span className="nx-record-chip" data-tone={tone}>
      {tone !== "neutral" ? (
        <i className="nx-record-chip-dot" aria-hidden />
      ) : null}
      {label}
    </span>
  );
}

/**
 * "12 of 48 · ‹ Previous | Next ›" — the record's place in the list it was
 * opened from (order and filters kept in the URL by DataTable). Renders
 * nothing when the record was not opened from a list.
 */
export function RecordBandPager() {
  const context = useListReturnContext();
  if (!context || !context.recordPath || context.count < 2) return null;

  return (
    <nav className="nx-record-pager" aria-label="Records in list">
      <span className="tabular-nums">
        {context.position} of {context.count}
      </span>
      {context.previousHref ? (
        <Link href={context.previousHref} aria-label="Previous record">
          <ChevronLeft className="size-3.5" aria-hidden />
          Previous
        </Link>
      ) : (
        <span aria-disabled="true">
          <ChevronLeft className="size-3.5" aria-hidden />
          Previous
        </span>
      )}
      <span className="nx-record-pager-rule" aria-hidden />
      {context.nextHref ? (
        <Link href={context.nextHref} aria-label="Next record">
          Next
          <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      ) : (
        <span aria-disabled="true">
          Next
          <ChevronRight className="size-3.5" aria-hidden />
        </span>
      )}
    </nav>
  );
}

/**
 * Route-based section tabs inside the band. The active tab takes the canvas
 * colour so it reads as joined to the page below. Secondary destinations go
 * into a "More" menu.
 */
export function RecordBandTabs({
  tabs,
  more = [],
  ariaLabel,
  scroll,
}: {
  tabs: RecordTab[];
  more?: RecordTab[];
  ariaLabel: string;
  /** Pass false to keep the scroll position when switching tabs. */
  scroll?: boolean;
}) {
  const moreActive = more.some((item) => item.current);
  const activeMore = more.find((item) => item.current);

  return (
    <nav className="nx-record-tabs" aria-label={ariaLabel}>
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          scroll={scroll}
          className="nx-record-tab"
          aria-current={tab.current ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
      {more.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="nx-record-tab"
            aria-label="More sections"
            aria-current={moreActive ? "true" : undefined}
          >
            {activeMore ? activeMore.label : "More"}
            <ChevronDown className="size-3.5 opacity-80" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            {more.map((item) => (
              <DropdownMenuItem
                key={item.id}
                nativeButton={false}
                render={<Link href={item.href} />}
                className={cn("rounded-lg", item.current && "bg-muted font-medium")}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </nav>
  );
}

/**
 * The bold record band: theme gradient, large title, subtitle, status chips,
 * pill actions on the right, list pager and the section tabs.
 */
export function RecordBand({
  title,
  eyebrow,
  subtitle,
  chips,
  actions,
  photo,
  icon,
  tabs,
  titleBadge,
}: {
  title: string;
  /** Small label at the top left (record number, kind). Hidden on phones. */
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  chips?: ReactNode;
  actions?: ReactNode;
  /** RecordPhoto; omitted for records without a picture. */
  photo?: ReactNode;
  /** Icon element (e.g. `<FileSignature />`) shown in a tile beside the
   *  title for records without a photo. An element, not a component, so
   *  server pages can pass it to this client component. */
  icon?: ReactNode;
  /** RecordBandTabs. */
  tabs?: ReactNode;
  /** Optional inline element after the title (e.g. copy number). */
  titleBadge?: ReactNode;
}) {
  return (
    <header className="nx-record-band" data-slot="record-band">
      {photo}
      <div className="nx-record-band-top">
        {eyebrow ? <span className="nx-record-band-eyebrow">{eyebrow}</span> : null}
        <RecordBandPager />
      </div>
      <div className="nx-record-who">
        {icon ? (
          <span className="nx-record-band-icon" aria-hidden>
            {icon}
          </span>
        ) : null}
        <div className="nx-record-identity">
          <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
            <h1 className="nx-record-title">{title}</h1>
            {titleBadge}
          </div>
          {subtitle ? <div className="nx-record-subtitle">{subtitle}</div> : null}
          {chips ? <div className="nx-record-chips">{chips}</div> : null}
        </div>
        {actions ? (
          <div className="nx-record-band-actions" data-slot="record-actions">
            {actions}
          </div>
        ) : null}
      </div>
      {tabs}
    </header>
  );
}
