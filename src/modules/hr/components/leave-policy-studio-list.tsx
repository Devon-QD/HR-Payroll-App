"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Input } from "@/components/ui/input";
import { searchStudioRows, type StudioRow, type StudioTone } from "@/src/modules/hr/lib/leave-policy-studio";

const TONE: Record<StudioTone, string> = {
  good: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  wait: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  off: "bg-muted text-foreground",
};

/** A section's policies: search, then open the setting behind one. */
export function LeavePolicyStudioList({ rows, empty, label }: { rows: StudioRow[]; empty: string; label: string }) {
  const [query, setQuery] = useState("");
  const shown = searchStudioRows(rows, query);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-3">
      <Input type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} className="max-w-sm" />
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">Nothing matches &quot;{query}&quot;.</p> : null}
      <ul className="divide-y divide-border" data-testid="leave-policy-studio-list">
        {shown.map((row) => (
          <li key={row.id}>
            <Link href={row.href} className="group -mx-2 flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-muted/60 focus-visible:outline-2">
              <span className="min-w-0 flex-1 space-y-0.5 text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-heading">{row.title}</span>
                  {row.status ? <span className={`rounded-full px-2 py-0.5 text-xs ${TONE[row.status.tone]}`}>{row.status.label}</span> : null}
                </span>
                {row.lines.map((line, index) => (
                  <span key={index} className="block break-words text-muted-foreground">{line}</span>
                ))}
              </span>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
