import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PackagePlus, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { DeployForm } from "@/src/modules/assets/components/deploy-form";
import { getAssetAssignEmployees, getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getDeployView, listDeployableModels } from "@/src/modules/assets/data/get-deploy";
import { modelStockLine } from "@/src/modules/assets/lib/model-stock";

export const metadata: Metadata = { title: "Give out several at once" };
export const dynamic = "force-dynamic";

/**
 * Deploy: machines of one model on the shelf (status Available), handed out
 * to people or places several at a time. Without a model chosen, lists the
 * models that have some in store.
 */
export default async function AssetDeployPage({ searchParams }: { searchParams: Promise<{ like?: string }> }) {
  if (!(await isFeatureEnabled("assets"))) notFound();
  const [access, params] = await Promise.all([requireAssetAccess("assign"), searchParams]);

  if (!params.like) {
    const models = await listDeployableModels(access);
    return (
      <PageShell size="lg">
        <PageHeader title="Give out several at once" description="Choose a model, then give its machines on the shelf to people or places, several at a time." icon={Send} />
        <div className="mt-4">
          {models.length === 0 ? (
            <CalmCard title="Nothing in store">
              <p className="text-sm text-muted-foreground">No machines with a model name are Available. Receive new ones with Bulk receive; they arrive as Available.</p>
            </CalmCard>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border" data-testid="deploy-models">
              {models.map((m) => (
                <li key={m.anchorId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{m.label}</p>
                    <p className="text-xs text-muted-foreground">{modelStockLine(m.counts)}</p>
                  </div>
                  <Button size="sm" nativeButton={false} render={<Link href={`/assets/deploy?like=${m.anchorId}`} />}>
                    Give out
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PageShell>
    );
  }

  const view = await getDeployView(access, params.like);
  if (!view) notFound();
  const [employees, locations, departments] = await Promise.all([
    getAssetAssignEmployees(),
    getAssetLocations(),
    getDepartmentOptions(access.organizationId),
  ]);

  return (
    <PageShell size="lg">
      <PageHeader
        title={`Give out ${view.label}`}
        description={modelStockLine(view.counts)}
        icon={Send}
        actions={
          <Button variant="outline" nativeButton={false} render={<Link href="/assets/receive" />}>
            <PackagePlus data-icon="inline-start" />
            Receive more
          </Button>
        }
      />
      <div className="mt-4">
        {view.rows.length === 0 ? (
          <CalmCard title="None in store">
            <p className="text-sm text-muted-foreground">Every {view.label} you may assign is already out. Receive more with Bulk receive.</p>
          </CalmCard>
        ) : (
          <DeployForm
            rows={view.rows}
            employees={employees.map((e) => ({
              id: e.id,
              label: `${e.preferredName?.trim() || e.firstName} ${e.lastName} · ${e.employeeNumber}${e.workforceCategory === "BOARD" ? " (Board)" : ""}`,
            }))}
            locations={locations.map((l) => ({ id: l.id, label: l.name }))}
            departments={departments.map((d) => ({ id: d.id, label: d.label }))}
          />
        )}
      </div>
    </PageShell>
  );
}
