import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ExternalLink, List, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { Term } from "@/src/components/ui/term";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import {
  AssetListPanelLayout,
  AssetPickList,
  AssetPickRow,
  AssetSidePanel,
  PanelFacts,
  Pill,
  withParams,
} from "@/src/modules/assets/components/asset-list-panel";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getDepartmentDirectory } from "@/src/modules/assets/data/get-departments";
import {
  DEPARTMENT_ASSET_ROLE_LABELS,
  DEPARTMENT_KIND_LABELS,
  isDepartmentAssetRole,
  isDepartmentKind,
} from "@/src/modules/assets/lib/department-tree";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = {
  title: "Departments",
};

export const dynamic = "force-dynamic";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const roleLabel = (role: string) => (isDepartmentAssetRole(role) ? DEPARTMENT_ASSET_ROLE_LABELS[role] : role);

/**
 * The department tree as the asset register sees it: who answers for each
 * department's assets, and how many assets each is responsible for. The tree
 * itself is kept in People › Organization. A picked department opens in the
 * side panel; custodians are changed on its full record.
 */
export default async function AssetDepartmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ selected?: string }>;
}) {
  const access = await requireAssetAccess("view");
  const { selected } = await searchParams;
  // Whole-register counts only for someone who sees every asset.
  const showCounts = access.canEverywhere("view");
  const rows = await getDepartmentDirectory(access.organizationId, showCounts);
  const picked = rows.find((row) => row.id === selected) ?? null;

  const panel = picked ? (
    <AssetSidePanel
      label="Department details"
      testId="department-panel"
      eyebrow={picked.path.split(" › ").slice(0, -1).join(" › ") || "Top level"}
      title={picked.name}
      closeHref="/assets/departments"
    >
      <PanelFacts
        items={[
          ["Type", picked.kind && isDepartmentKind(picked.kind) ? DEPARTMENT_KIND_LABELS[picked.kind] : <Pill tone="warning">Needs a type</Pill>],
          ...(picked.code ? ([["Code", picked.code]] as Array<[string, string]>) : []),
          ...(showCounts ? ([["Responsible for", plural(picked.assetCount, "asset")]] as Array<[string, string]>) : []),
          ...(picked.isActive ? [] : ([["Status", "Inactive"]] as Array<[string, string]>)),
        ]}
      />
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Who answers for its assets</h3>
        {picked.custodians.length > 0 ? (
          <ul className="divide-y divide-border/60 rounded-lg border border-border/70 text-sm">
            {picked.custodians.map((c) => (
              <li key={`${c.role}-${c.name}`} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="font-medium">{c.name}</span>
                <Pill>{roleLabel(c.role)}</Pill>
              </li>
            ))}
          </ul>
        ) : picked.inheritsCustodianFrom ? (
          <p className="text-sm">The custodian of {picked.inheritsCustodianFrom}, the nearest department above it.</p>
        ) : (
          <p className="text-sm text-warning-ink">No custodian here or above it.</p>
        )}
      </section>
      <div className="flex flex-wrap gap-2">
        <Button nativeButton={false} render={<Link href={`/assets/departments/${picked.id}`} />}>
          <ExternalLink />
          Open to change custodians
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link href={`/assets?department=${picked.id}`} />}>
          <List />
          Its assets
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link href={`/people/structure/departments/${picked.id}`} />}
        >
          <Pencil />
          Name and place
        </Button>
      </div>
    </AssetSidePanel>
  ) : (
    <AssetSidePanel label="Department details" testId="department-panel" title="Pick a department">
      <p className="text-sm text-muted-foreground">
        Pick a department to see who answers for its assets. Where a team has no custodian of its own, the nearest
        department above it answers for them.
      </p>
      <p className="text-sm text-muted-foreground">
        Departments, where they sit and their names are kept in{" "}
        <Link href="/people/structure?tab=structure" className="underline">
          People › Organization
        </Link>
        .
      </p>
    </AssetSidePanel>
  );

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Resources"
        description={
          <>
            <Term code="CUSTODIAN">Custodians</Term> and asset officers by department.
          </>
        }
        icon={Building2}
      />
      <AssetSectionTabs access={access} current="departments" />

      <AssetListPanelLayout
        panelFirst={Boolean(picked)}
        list={
          rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No departments yet.
            </p>
          ) : (
            <AssetPickList label="Departments" testId="department-tree">
              {rows.map((row) => (
                <AssetPickRow
                  key={row.id}
                  href={withParams("/assets/departments", { selected: row.id })}
                  selected={row.id === picked?.id}
                  depth={row.depth}
                  end={showCounts ? plural(row.assetCount, "asset") : undefined}
                >
                  <span className={row.depth === 0 ? "font-semibold" : "font-medium"}>{row.name}</span>
                  {row.kind && isDepartmentKind(row.kind) ? <Pill>{DEPARTMENT_KIND_LABELS[row.kind]}</Pill> : null}
                  {row.isActive ? null : <Pill>Inactive</Pill>}
                  <span className="w-full text-xs text-muted-foreground">
                    {row.custodians.length > 0
                      ? row.custodians.map((c) => `${roleLabel(c.role)}: ${c.name}`).join(" · ")
                      : row.inheritsCustodianFrom
                        ? `Custodian from ${row.inheritsCustodianFrom}`
                        : "No custodian"}
                  </span>
                </AssetPickRow>
              ))}
            </AssetPickList>
          )
        }
        panel={panel}
      />
    </PageShell>
  );
}
