import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { ActionList } from "@/src/modules/registry/components/registry-governance-ui";
import { toActionViews } from "@/src/modules/registry/data/governance-view";
import { requireCapability, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { listActions, registryPeopleOptions, type ActionView } from "@/src/modules/registry/services/registry-governance";

export const metadata: Metadata = { title: "Actions" };
export const dynamic = "force-dynamic";

const VIEWS: { id: ActionView; label: string; empty: string }[] = [
  { id: "mine", label: "Mine", empty: "Nothing assigned to you is open." },
  { id: "overdue", label: "Overdue", empty: "No overdue actions." },
  { id: "open", label: "All open", empty: "No open actions." },
  { id: "done", label: "Done", empty: "No completed actions yet." },
];

export default async function ActionsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  requireCapability(viewer, "actions");
  const current = VIEWS.find((row) => row.id === params.view) ?? VIEWS[0];
  const rows = await listActions(viewer, current.id);
  const [actions, people] = await Promise.all([
    toActionViews(viewer.organizationId, rows),
    rows.some((row) => row.canManage) ? registryPeopleOptions(viewer.organizationId) : [],
  ]);
  return (
    <PageShell size="xl">
      <PageHeader title="Actions" description="Follow-ups from decisions, letters and other references, with who owns them and when they are due." />
      <WorkspaceEntityTabs
        ariaLabel="Action views"
        tabs={VIEWS.map((row) => ({ id: row.id, label: row.label, href: `/registry/actions?view=${row.id}`, current: row.id === current.id }))}
      />
      <div className="mt-4">
        <ActionList actions={actions} people={people} showRecord empty={current.empty} />
      </div>
    </PageShell>
  );
}
