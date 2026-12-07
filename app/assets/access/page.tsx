import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { ENFORCED_ASSET_ACTIONS } from "@/src/modules/assets/authz/asset-actions";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  GiveAssetAccessForm,
  RevokeAssetAccessForm,
} from "@/src/modules/assets/components/asset-access-forms";
import {
  getAssetGrantOptions,
  listAssetGrants,
  type AssetGrantRow,
} from "@/src/modules/assets/data/get-asset-grants";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = {
  title: "Asset access",
};

export const dynamic = "force-dynamic";

const ACTION_OPTIONS = Object.entries(ENFORCED_ASSET_ACTIONS).map(([code, description]) => ({
  code,
  description: description ?? code,
}));

function scopeLabel(row: AssetGrantRow): string {
  if (row.organisationWide) return "Every asset";
  const parts = [
    ...(row.groups.length ? [row.groups.map((g) => g.label).join(", ")] : []),
    row.categoryCodes.length ? row.categoryCodes.map(labelAssetEnum).join(", ") : "Any category",
    row.locations.length ? row.locations.map((l) => l.label).join(", ") : "any location",
    ...(row.departments.length ? [`responsible: ${row.departments.map((d) => d.label).join(", ")}`] : []),
  ];
  return parts.join(" · ");
}

function statusLabel(row: AssetGrantRow): string {
  if (row.revokedAt) return `Revoked ${formatDisplayDate(row.revokedAt)}`;
  if (row.active) return row.effectiveUntil ? `Until ${formatDisplayDate(row.effectiveUntil)}` : "Active";
  if (new Date(row.effectiveFrom) > new Date()) return `From ${formatDisplayDate(row.effectiveFrom)}`;
  return "Ended";
}

/**
 * Scoped asset access. Role permissions (assets.view / assets.manage) still
 * give organisation-wide access; these grants add narrower access on top.
 */
export default async function AssetAccessPage() {
  const access = await requireAssetAccess("manage_permissions");
  if (!access.canEverywhere("manage_permissions")) notFound();

  const [rows, options] = await Promise.all([
    listAssetGrants(access.organizationId),
    getAssetGrantOptions(access.organizationId),
  ]);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Asset access"
        description="Give people or roles access to some asset categories or locations only. Holders of the Assets view or manage permission keep organisation-wide access."
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="access" />

      <section className="mt-6 space-y-3 rounded-lg border border-border/70 p-4">
        <h2 className="text-sm font-semibold">Give access</h2>
        <GiveAssetAccessForm options={options} actions={ACTION_OPTIONS} />
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-sm font-semibold">Access given</h2>
        <DataTable
          caption="Asset access grants"
          rows={rows}
          getRowId={(row) => row.id}
          empty={
            <EmptyState
              variant="dashed"
              description="No scoped access yet. Everyone with asset access has it through their role."
            />
          }
          columns={[
            {
              id: "subject",
              header: "Who",
              cell: (row) => (
                <span className="font-medium">
                  {row.subject.label}
                  {row.subject.kind !== "user" ? (
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({row.subject.kind === "role" ? "role" : "group members"})
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              id: "actions",
              header: "May",
              cell: (row) => row.actions.join(", "),
            },
            {
              id: "scope",
              header: "On",
              hideBelow: "md",
              cell: (row) => scopeLabel(row),
            },
            {
              id: "status",
              header: "Status",
              card: "subtitle",
              cell: (row) => (
                <span className={row.active ? undefined : "text-muted-foreground"}>
                  {statusLabel(row)}
                  {row.delegatedFromGrantId ? " · delegated" : ""}
                </span>
              ),
            },
            {
              id: "revoke",
              header: "",
              align: "end",
              cell: (row) => (
                <span className="flex items-center justify-end gap-1">
                  {row.revokedAt ? null : <RevokeAssetAccessForm grantId={row.id} />}
                  <RemoveRecordButton kind="assetAccessGrant" id={row.id} name="this grant" iconOnly />
                </span>
              ),
            },
          ]}
        />
      </section>
    </PageShell>
  );
}
