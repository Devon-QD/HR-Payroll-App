"use client";

import Link from "next/link";
import { Workflow } from "lucide-react";

import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
import { NewWorkflow } from "@/src/modules/governance/components/new-workflow";
import { KindList, StateBadges, useLibraryFilter } from "@/src/modules/governance/components/workflow-library";
import { WorkflowMenu } from "@/src/modules/governance/components/workflow-menu";
import type { Library, TemplateRow } from "@/src/modules/governance/data/studio";
import { CATEGORIES } from "@/src/modules/governance/lib/library";

export function StudioList({ library, canEdit, canPublish, inUse }: { library: Library; canEdit: boolean; canPublish: boolean; /** Leave has been switched to these workflows. */ inUse: boolean }) {
  const { workflows, kinds } = library;
  const filter = useLibraryFilter(workflows);
  return (
    <div className="space-y-6">
      {inUse ? null : <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm" data-testid="studio-not-in-use">Leave still uses the earlier approval route. Published workflows start working when leave is switched over in <Link href="/settings/approvals?tab=advanced" className="font-medium underline underline-offset-2">Settings → Approvals</Link>.</p>}
      {workflows.length ? <div className="flex flex-wrap items-center gap-2"><div className="flex min-w-0 flex-1 basis-64 flex-wrap gap-2 sm:max-w-xl">{filter.fields}</div>{canEdit ? <div className="ml-auto"><NewWorkflow /></div> : null}</div> : null}
      {workflows.length ? CATEGORIES.map((c) => {
        const rows = filter.rows.filter((w) => w.categories.includes(c.id)), mine = kinds.filter((k) => k.category === c.id);
        if (!rows.length && filter.narrowed) return null;
        return (
          <section key={c.id} aria-labelledby={`cat-${c.id}`} className="space-y-3">
            <h2 id={`cat-${c.id}`} className="flex items-baseline gap-2 text-base font-semibold text-heading">{c.name}<span className="text-sm font-normal text-muted-foreground">{rows.length} {rows.length === 1 ? "workflow" : "workflows"}</span></h2>
            {rows.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map((w) => <Card key={w.id} w={w} canEdit={canEdit} canPublish={canPublish} inUse={inUse} />)}</ul> : null}
            {filter.narrowed || !mine.length ? null : <details className="rounded-xl border border-border bg-card p-3 text-sm"><summary className="cursor-pointer rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40">{c.kinds}, and the workflow each one uses</summary><div className="mt-2"><KindList kinds={mine} workflows={workflows} /></div></details>}
          </section>
        );
      }) : <EmptyState icon={Workflow} title="No workflows yet" description="Start from a ready-made route and change it to suit." action={canEdit ? <NewWorkflow /> : null} />}
      {filter.rows.length || !filter.narrowed ? null : <p className="text-sm text-muted-foreground">Nothing matches.</p>}
    </div>
  );
}

function Card({ w, canEdit, canPublish, inUse }: { w: TemplateRow; canEdit: boolean; canPublish: boolean; inUse: boolean }) {
  return (
    <li className="relative">
      <Link href={`/governance/studio/${w.id}`} className="block h-full space-y-3 rounded-xl border border-border bg-card p-4 text-sm outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/40">
        <span className={cn("flex flex-wrap items-center gap-2", canEdit && "pr-9")}><span className="font-semibold text-heading">{w.name}</span><StateBadges w={w} inUse={inUse} /></span>
        {w.description ? <span className="block text-muted-foreground">{w.description}</span> : null}
        <span className="block">{w.stages.join(" → ") || "No stages"}</span>
        <span className="block text-xs text-muted-foreground">{w.archived ?? (w.uses.length ? `Used for ${w.uses.slice(0, 3).join("; ")}${w.uses.length > 3 ? ` and ${w.uses.length - 3} more` : ""}` : "Not used for any request yet")}{w.open ? ` · ${w.open} open` : ""}</span>
      </Link>
      {canEdit ? <div className="absolute right-2 top-2 flex flex-wrap justify-end"><WorkflowMenu workflow={w} canPublish={canPublish} editHref={`/governance/studio/${w.id}`} /></div> : null}
    </li>
  );
}
