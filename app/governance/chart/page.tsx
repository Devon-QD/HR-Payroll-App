import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { todayIsoDate } from "@/src/lib/today";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { OrganisationChart } from "@/src/modules/governance/components/organisation-chart";
import { requireGovernanceView, type GovernanceViewer } from "@/src/modules/governance/data/access";
import { loadWorkspace } from "@/src/modules/governance/data/workspace";

export const metadata: Metadata = { title: "Organisation chart" };
export const dynamic = "force-dynamic";

type Params = { view?: string; focus?: string; asOf?: string };

async function Chart({ viewer, params }: { viewer: GovernanceViewer; params: Params }) {
  const past = params.asOf && /^\d{4}-\d{2}-\d{2}$/.test(params.asOf) && params.asOf < todayIsoDate() && !Number.isNaN(Date.parse(params.asOf)) ? params.asOf : null;
  const workspace = await loadWorkspace(viewer.organizationId, past ? new Date(`${past}T00:00:00.000Z`) : undefined);
  return (
    <>
      {workspace.problems.length ? (
        <details className="rounded-card border border-warning/40 bg-warning/10 p-3 text-sm">
          <summary className="flex cursor-pointer items-center gap-2"><TriangleAlert className="size-4 text-warning-ink" aria-hidden />{workspace.problems.length} {workspace.problems.length === 1 ? "thing needs" : "things need"} attention in the structure</summary>
          <ul className="mt-2 list-disc space-y-1 pl-6">{workspace.problems.map((p, i) => <li key={i}>{p.href ? <Link className="underline-offset-4 hover:underline" href={p.href}>{p.text}</Link> : p.text}</li>)}</ul>
        </details>
      ) : null}
      <OrganisationChart key={workspace.asOf} workspace={workspace} canEditStructure={viewer.canManagePeople} canEditRelationships={viewer.canManage} initialView={params.view ?? "people"} focus={params.focus ?? null} historical={past != null} />
    </>
  );
}

export default async function GovernanceChartPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [viewer, params] = await Promise.all([requireGovernanceView(), searchParams]);
  return (
    <GovernanceFrame area="chart" title="Organisation chart" description="Who reports to whom, and who signs for them.">
      <Suspense fallback={<Skeleton className="h-[34rem] w-full" />}><Chart viewer={viewer} params={params} /></Suspense>
    </GovernanceFrame>
  );
}
