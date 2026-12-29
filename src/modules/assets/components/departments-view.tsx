import Link from "next/link";
import { ExternalLink, List, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  AssetListPanelLayout,
  AssetPickList,
  AssetPickRow,
  AssetSidePanel,
  PanelFacts,
  Pill,
  withParams,
} from "@/src/modules/assets/components/asset-list-panel";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { getDepartmentDirectory } from "@/src/modules/assets/data/get-departments";
import {
  DEPARTMENT_ASSET_ROLE_LABELS,
  DEPARTMENT_KIND_LABELS,
  isDepartmentAssetRole,
  isDepartmentKind,
} from "@/src/modules/assets/lib/department-tree";

const BASE = "/assets/people?view=departments";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const roleLabel = (role: string) => (isDepartmentAssetRole(role) ? DEPARTMENT_ASSET_ROLE_LABELS[role] : role);

/**
 * The department tree as the asset register sees it: who answers for each
 * department's assets, and how many assets each is responsible for. The tree
 * itself is kept in People › Organization. A picked department opens in the
 * side panel; contacts are changed on its full record.
 */
export async function DepartmentsView({ access, selected }: { access: AssetAccess; selected?: string }) {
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
      closeHref={BASE}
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
        <h3 className="text-sm font-semibold">Asset contacts</h3>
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
          Open to change contacts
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
        Pick a department to see who to ask about its assets. Where a team has no custodian of its own, the nearest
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
                  href={withParams("/assets/people", { view: "departments", selected: row.id })}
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
  );
}
