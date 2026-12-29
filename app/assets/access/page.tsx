import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { describeAssetActions, ENFORCED_ASSET_ACTIONS } from "@/src/modules/assets/authz/asset-actions";
import { RegisterAccessBoard } from "@/src/modules/assets/components/register-access-board";
import { getRegisterAccess } from "@/src/modules/assets/data/get-register-access";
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
import { accessDay } from "@/src/modules/assets/lib/register-cover";
import { REGISTER_LEVEL_LABELS, registerLevelOf } from "@/src/modules/assets/lib/asset-registers";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = {
  title: "Who manages what",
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
  if (row.active) return row.effectiveUntil ? `Until ${formatDisplayDate(accessDay(row.effectiveUntil))}` : "Active";
  if (new Date(row.effectiveFrom) > new Date()) return `From ${formatDisplayDate(row.effectiveFrom)}`;
  return "Ended";
}

/**
 * Who looks after each asset register. Role permissions (assets.view /
 * assets.manage) still give organisation-wide access; what is given here adds
 * narrower access on top. Anything the register cards cannot show (some
 * categories, places or dates only) is under Other access.
 */
export default async function AssetAccessPage() {
  const access = await requireAssetAccess("manage_permissions");
  if (!access.canEverywhere("manage_permissions")) notFound();

  const [registers, rows, options] = await Promise.all([
    getRegisterAccess(access),
    listAssetGrants(access.organizationId),
    getAssetGrantOptions(access.organizationId),
  ]);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Who manages what"
        description="Give each register to a department, to named people, or both."
        icon={ShieldCheck}
        actions={
          access.canEverywhere("configure_categories") ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/setup?add=1" />}>
              <Plus />
              New register
            </Button>
          ) : undefined
        }
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="access" />

      <RegisterAccessBoard {...registers} />

      <details className="rounded-lg border border-border/70" data-testid="asset-access-other">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
          Other access
          <span className="ml-2 font-normal text-muted-foreground">Only some categories, places or dates, or a whole role</span>
        </summary>
        <div className="border-t border-border/70 p-4">
          <GiveAssetAccessForm options={options} actions={ACTION_OPTIONS} />
        </div>
      </details>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">All access given, with past changes</h2>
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
                      ({row.subject.kind === "role" ? "role" : row.subject.kind === "department" ? "department" : "group members"})
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              id: "actions",
              header: "May",
              cell: (row) => {
                const level = registerLevelOf(row.actions);
                return level ? REGISTER_LEVEL_LABELS[level] : describeAssetActions(row.actions);
              },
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
