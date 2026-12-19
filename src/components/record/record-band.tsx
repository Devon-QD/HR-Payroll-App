"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link, { useLinkStatus } from "next/link";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useListReturnContext } from "@/src/components/app/collection/list-context";
import { HelpLink } from "@/src/components/layout/help-link";

import { fitBandTabs } from "./band-tabs-fit";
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
        <HoverPrefetchLink href={context.previousHref} aria-label="Previous record">
          <ChevronLeft className="size-3.5" aria-hidden />
          Previous
        </HoverPrefetchLink>
      ) : (
        <span aria-disabled="true">
          <ChevronLeft className="size-3.5" aria-hidden />
          Previous
        </span>
      )}
      <span className="nx-record-pager-rule" aria-hidden />
      {context.nextHref ? (
        <HoverPrefetchLink href={context.nextHref} aria-label="Next record">
          Next
          <ChevronRight className="size-3.5" aria-hidden />
        </HoverPrefetchLink>
      ) : (
        <span aria-disabled="true">
          Next
          <ChevronRight className="size-3.5" aria-hidden />
        </span>
      )}
    </nav>
  );
}

/** Loading cue on the clicked tab while its page loads (the band stays). */
function TabPendingHint() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className="nx-record-tab-pending" data-pending={pending ? "true" : "false"} />;
}

/**
 * Route-based section tabs inside the band. The active tab takes the canvas
 * colour so it reads as joined to the page below. The row never wraps: it
 * measures itself and moves primary tabs that do not fit into "More"
 * (secondary destinations always live there). The active tab stays visible.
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
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  // null until measured: render every primary tab (server / first paint).
  const [shown, setShown] = useState<number[] | null>(null);

  const activeIndex = tabs.findIndex((tab) => tab.current);
  const activeMore = more.find((item) => item.current);
  const triggerLabel = activeMore ? activeMore.label : "More";

  useLayoutEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure) return;

    const compute = () => {
      const items = Array.from(measure.children) as HTMLElement[];
      const trigger = items.pop();
      const style = getComputedStyle(nav);
      const available =
        nav.clientWidth -
        parseFloat(style.paddingLeft || "0") -
        parseFloat(style.paddingRight || "0");
      if (available <= 0) return;
      const next = fitBandTabs({
        widths: items.map((item) => item.getBoundingClientRect().width),
        moreWidth: trigger ? trigger.getBoundingClientRect().width : 0,
        available: Math.floor(available) - 1,
        gap: parseFloat(style.columnGap || "0") || 0,
        activeIndex,
        hasFixedMore: more.length > 0,
      });
      setShown((previous) =>
        previous &&
        previous.length === next.length &&
        previous.every((value, index) => value === next[index])
          ? previous
          : next,
      );
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(nav);
    // Web fonts change tab widths once they load.
    document.fonts?.ready.then(compute).catch(() => {});
    return () => observer.disconnect();
  }, [tabs, more.length, activeIndex, triggerLabel]);

  const visible = shown ? shown.map((index) => tabs[index]) : tabs;
  const overflow = shown
    ? tabs.filter((_, index) => !shown.includes(index))
    : [];
  const menu = [...overflow, ...more];
  const menuActive = menu.some((item) => item.current);

  return (
    <nav ref={navRef} className="nx-record-tabs" aria-label={ariaLabel}>
      {visible.map((tab) => (
        <HoverPrefetchLink
          key={tab.id}
          href={tab.href}
          scroll={scroll}
          className="nx-record-tab"
          aria-current={tab.current ? "page" : undefined}
        >
          {tab.label}
          <TabPendingHint />
        </HoverPrefetchLink>
      ))}
      {menu.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="nx-record-tab"
            aria-label="More sections"
            aria-current={menuActive ? "true" : undefined}
          >
            {triggerLabel}
            <ChevronDown className="size-3.5 opacity-80" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            {menu.map((item) => (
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
      {/* Invisible copy of every primary tab + the trigger, for measuring. */}
      <div ref={measureRef} className="nx-record-tabs-measure" aria-hidden>
        {tabs.map((tab) => (
          <span key={tab.id} className="nx-record-tab">
            {tab.label}
          </span>
        ))}
        <span className="nx-record-tab">
          {triggerLabel}
          <ChevronDown className="size-3.5" />
        </span>
      </div>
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
  helpHref,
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
  /** Small Help link at the top right (a Guides anchor); `null` hides it. */
  helpHref?: string | null;
}) {
  return (
    <header className="nx-record-band" data-slot="record-band">
      {photo}
      <div className="nx-record-band-top">
        {eyebrow ? <span className="nx-record-band-eyebrow">{eyebrow}</span> : null}
        {helpHref === null ? null : (
          <HelpLink
            href={helpHref}
            className="h-5 px-1 text-xs text-inherit hover:bg-[color-mix(in_srgb,var(--primary-foreground)_18%,transparent)] hover:text-inherit"
          />
        )}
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
