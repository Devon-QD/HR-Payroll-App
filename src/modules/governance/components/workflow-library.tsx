"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { NewWorkflow } from "@/src/modules/governance/components/new-workflow";
import type { Library, TemplateRow } from "@/src/modules/governance/data/studio";
import { CATEGORIES, inLibrary, LIBRARY_VIEWS, type KindRow, type LibraryView } from "@/src/modules/governance/lib/library";

/** Search and state, the same on the library page and in the Studio. */
export function useLibraryFilter(workflows: readonly TemplateRow[], startOn: LibraryView = "current") {
  const [view, setView] = useState<LibraryView>(startOn);
  const [search, setSearch] = useState("");
  const fields = (
    <>
      <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" aria-label="Search workflows" placeholder="Search" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <select aria-label="Show" className="min-w-0" value={view} onChange={(e) => setView(e.target.value as LibraryView)}>{LIBRARY_VIEWS.map((v) => <option key={v.id} value={v.id}>{v.name} ({inLibrary(workflows, v.id).length})</option>)}</select>
    </>
  );
  return { rows: inLibrary(workflows, view, search), fields, narrowed: view !== "current" || search.trim() !== "" };
}

export function StateBadges({ w, inUse }: { w: TemplateRow; inUse: boolean }) {
  if (w.archived) return <Badge variant="secondary">Archived</Badge>;
  return (
    <>
      {w.liveVersion ? <Badge variant={inUse ? "success" : "info"}>{inUse ? "Live" : "Published"}, version {w.liveVersion}</Badge> : w.scheduled || w.submitted ? null : <Badge variant="secondary">Not published</Badge>}
      {w.hasDraft && w.liveVersion ? <Badge variant="warning">Draft</Badge> : null}
      {w.submitted ? <Badge variant="info">Being checked</Badge> : null}
      {w.scheduled ? <Badge variant="info">From {formatDisplayDate(w.scheduled)}</Badge> : null}
    </>
  );
}

/** What each kind of request uses. A kind opens its workflow, ready to try with that request. */
export function KindList({ kinds, workflows }: { kinds: readonly KindRow[]; workflows: readonly TemplateRow[] }) {
  return (
    <ul className="divide-y divide-border">
      {kinds.map((k) => {
        const uses = workflows.find((w) => w.id === k.templateId);
        const text = [uses?.name, k.note, k.exceptions && k.templateId ? `${k.exceptions} ${k.exceptions === 1 ? "rule" : "rules"} for some people` : null].filter(Boolean).join(" · ");
        const inside = <><span className="block font-medium">{k.name}</span><span className="block text-xs text-muted-foreground">{text}</span></>;
        return <li key={k.code}>{uses ? <Link href={`/governance/studio/${uses.id}?request=${encodeURIComponent(k.code)}`} className="block rounded-md px-2 py-1.5 outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring/40">{inside}</Link> : <span className="block px-2 py-1.5">{inside}</span>}</li>;
      })}
    </ul>
  );
}

/** The Studio's left panel: every workflow under its category, with the one on screen marked. */
export function LibraryPanel({ library, current, canEdit, inUse }: { library: Library; current: string; canEdit: boolean; inUse: boolean }) {
  const filter = useLibraryFilter(library.workflows, library.workflows.find((w) => w.id === current)?.archived ? "ARCHIVED" : "current");
  return (
    <nav aria-label="Workflow library" className="space-y-4 text-sm" data-testid="library-panel">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-heading">Library</h2>{canEdit ? <NewWorkflow short /> : null}</div>
      <div className="grid gap-2">{filter.fields}</div>
      {CATEGORIES.map((c) => {
        const rows = filter.rows.filter((w) => w.categories.includes(c.id)), kinds = library.kinds.filter((k) => k.category === c.id);
        if (!rows.length && filter.narrowed) return null;
        return (
          <section key={c.id} aria-label={c.name}>
            <h3 className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">{c.name}<span className="tabular-nums">{rows.length}</span></h3>
            <ul className="mt-1 space-y-0.5">
              {rows.map((w) => <li key={w.id}><Link href={`/governance/studio/${w.id}`} aria-current={w.id === current ? "page" : undefined} className={cn("block rounded-md px-2 py-1.5 outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring/40", w.id === current && "bg-tint text-primary")}><span className="block font-medium">{w.name}</span><span className="block text-xs text-muted-foreground">{shortState(w, inUse)}</span></Link></li>)}
              {rows.length ? null : <li className="px-2 py-1 text-xs text-muted-foreground">No workflows</li>}
            </ul>
            {filter.narrowed || !kinds.length ? null : <details className="mt-1"><summary className="cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40">{c.kinds} ({kinds.length})</summary><KindList kinds={kinds} workflows={library.workflows} /></details>}
          </section>
        );
      })}
      {filter.rows.length || !filter.narrowed ? null : <p className="text-muted-foreground">Nothing matches.</p>}
    </nav>
  );
}

function shortState(w: TemplateRow, inUse: boolean): string {
  if (w.archived) return "Archived";
  return [w.liveVersion ? (inUse ? "Live" : "Published") : null, w.hasDraft || !w.published && !w.submitted ? "Draft" : null, w.submitted ? "Being checked" : null, w.scheduled ? `From ${formatDisplayDate(w.scheduled)}` : null].filter(Boolean).join(" · ");
}
