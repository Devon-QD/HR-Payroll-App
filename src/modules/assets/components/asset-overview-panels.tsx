"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronRight, Copy, Hash, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CalmCard } from "@/src/components/record/detail";

/**
 * Building blocks of the asset page (refresh after phase D): a summary strip
 * of four tiles, compact cards for identifiers, custody and warranty, and a
 * details grid that lists only what is recorded and names the rest in one
 * line. Theme tokens only (no raw palette or dark: classes).
 */

/** Icon-only copy button (the label is for screen readers). */
export function CopyValueButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
      aria-label={copied ? "Copied" : `${label} ${value}`}
      title={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard may be blocked; ignore.
        }
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

export type StatTone = "neutral" | "good" | "warn" | "bad";

const TONE_DOT: Record<StatTone, string> = {
  neutral: "bg-muted-foreground/50",
  good: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
};

/** One tile of the summary strip. Clicking it opens the tab that holds the detail. */
export function StatTile({
  icon: Icon,
  label,
  value,
  detail,
  tone = "neutral",
  onOpen,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: StatTone;
  onOpen?: () => void;
  testId?: string;
}) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </span>
      <span className="mt-1.5 flex min-w-0 items-center gap-2 text-[0.9375rem] font-semibold text-foreground">
        <span className={cn("size-2 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden />
        <span className="truncate">{value}</span>
      </span>
      {detail ? <span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span> : null}
    </>
  );
  const className =
    "group relative block min-w-0 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors";
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cn(className, "hover:border-primary/40 hover:bg-muted/40")} data-testid={testId}>
      {body}
      <ChevronRight
        className="absolute top-3 right-3 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
        aria-hidden
      />
    </button>
  ) : (
    <div className={className} data-testid={testId}>
      {body}
    </div>
  );
}

/** A label above a value; used inside the details grid. */
export type DetailEntry = { label: string; value: ReactNode | null | undefined };

function isBlank(value: ReactNode | null | undefined): boolean {
  return value === null || value === undefined || value === false || (typeof value === "string" && value.trim() === "");
}

/**
 * The details grid: recorded values only. Anything not recorded is named once
 * underneath ("Not recorded: ownership, mobility · Add"), instead of a wall
 * of dashes.
 */
export function DetailsGrid({
  entries,
  editHref,
}: {
  entries: DetailEntry[];
  editHref?: string | null;
}) {
  const filled = entries.filter((entry) => !isBlank(entry.value));
  const missing = entries.filter((entry) => isBlank(entry.value)).map((entry) => entry.label.toLowerCase());
  return (
    <>
      {filled.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          {filled.map((entry) => (
            <div key={entry.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{entry.label}</dt>
              <dd className="mt-0.5 text-sm font-medium break-words text-foreground">{entry.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
      )}
      {missing.length > 0 ? (
        <p className="mt-4 border-t border-border/70 pt-3 text-xs text-muted-foreground" data-testid="asset-details-missing">
          Not recorded: {missing.join(", ")}
          {editHref ? (
            <>
              {" · "}
              <Link href={editHref} className="font-medium text-primary underline-offset-2 hover:underline">
                Add
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

/** Asset number, tag and serial, each copyable, in one card. */
export function IdentifiersCard({
  rows,
  footer,
}: {
  rows: Array<{ label: string; value: string | null; copyLabel: string }>;
  footer?: ReactNode;
}) {
  return (
    <CalmCard icon={Hash} title="Identifiers" headingLevel={3}>
      <dl className="divide-y divide-border/60">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-1.5 first:pt-0">
            <dt className="text-xs text-muted-foreground">{row.label}</dt>
            <dd className="flex min-w-0 items-center gap-0.5 text-sm font-medium">
              {row.value ? (
                <>
                  <span className="truncate font-mono text-[0.8125rem]">{row.value}</span>
                  <CopyValueButton value={row.value} label={row.copyLabel} />
                </>
              ) : (
                <span className="font-normal text-muted-foreground">Not recorded</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {footer ? <div className="mt-3 border-t border-border/70 pt-3">{footer}</div> : null}
    </CalmCard>
  );
}

/** Warranty as a bar: how much of the cover has been used. */
export function WarrantyMeter({
  startIso,
  endIso,
  nowMs,
}: {
  startIso: string | null;
  endIso: string;
  nowMs: number;
}) {
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00`).getTime();
  const start = startIso ? new Date(`${startIso.slice(0, 10)}T00:00:00`).getTime() : null;
  const daysLeft = Math.round((end - nowMs) / 86_400_000);
  const used =
    start !== null && end > start ? Math.min(100, Math.max(0, ((nowMs - start) / (end - start)) * 100)) : daysLeft < 0 ? 100 : null;
  const tone = daysLeft < 0 ? "bg-destructive" : daysLeft <= 90 ? "bg-warning" : "bg-success";
  return (
    <div className="space-y-1.5" data-testid="asset-warranty-meter">
      {used !== null ? (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="meter"
          aria-label="Warranty used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(used)}
        >
          <div className={cn("h-full rounded-full", tone)} style={{ width: `${used}%` }} />
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {daysLeft < 0
          ? `Ended ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} ago`
          : daysLeft === 0
            ? "Ends today"
            : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}
      </p>
    </div>
  );
}

/** Small key/value line for the side cards. */
export function SideRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right font-medium">{value}</span>
    </div>
  );
}
