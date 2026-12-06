import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getDepartmentDirectory } from "@/src/modules/assets/data/get-departments";
import {
  DEPARTMENT_ASSET_ROLE_LABELS,
  DEPARTMENT_KIND_LABELS,
  isDepartmentAssetRole,
  isDepartmentKind,
} from "@/src/modules/assets/lib/department-tree";

export const metadata: Metadata = {
  title: "Departments",
};

export const dynamic = "force-dynamic";

/**
 * The department tree as the asset register sees it: who answers for each
 * department's assets, and how many assets each is responsible for. The tree
 * itself is kept in People › Organization.
 */
export default async function AssetDepartmentsPage() {
  const access = await requireAssetAccess("view");
  // Whole-register counts only for someone who sees every asset.
  const rows = await getDepartmentDirectory(access.organizationId, access.canEverywhere("view"));

  return (
    <PageShell size="lg">
      <PageHeader
        title="Departments"
        description="Custodians and asset officers by department. Where a team has no custodian of its own, the nearest department above it answers for its assets."
      />
      <AssetSectionTabs access={access} current="departments" />
      <p className="mt-2 text-sm text-muted-foreground">
        Departments, where they sit and their names are kept in{" "}
        <Link href="/people/structure?tab=structure" className="underline">
          People › Organization
        </Link>
        .
      </p>

      <section className="mt-6">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No departments yet.</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-lg border border-border/70" data-testid="department-tree">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2"
                style={{ paddingLeft: `${1 + Math.min(row.depth, 6) * 1.25}rem` }}
              >
                <span>
                  <Link href={`/assets/departments/${row.id}`} className="font-medium hover:underline">
                    {row.name}
                  </Link>{" "}
                  <span className="text-xs text-muted-foreground">
                    {row.code ? `${row.code} · ` : ""}
                    {row.kind && isDepartmentKind(row.kind) ? DEPARTMENT_KIND_LABELS[row.kind] : "not classified"}
                    {row.isActive ? "" : " · inactive"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {row.custodians.length > 0
                      ? row.custodians
                          .map((c) => `${isDepartmentAssetRole(c.role) ? DEPARTMENT_ASSET_ROLE_LABELS[c.role] : c.role}: ${c.name}`)
                          .join(" · ")
                      : row.inheritsCustodianFrom
                        ? `Custodian from ${row.inheritsCustodianFrom}`
                        : "No custodian"}
                  </span>
                </span>
                {access.canEverywhere("view") ? (
                  <span className="text-xs text-muted-foreground">
                    {row.assetCount} asset{row.assetCount === 1 ? "" : "s"}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
