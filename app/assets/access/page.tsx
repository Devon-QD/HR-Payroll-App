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
import { getRegisterKinds } from "@/src/modules/assets/data/get-register-kinds";
import { getRegisterAccess } from "@/src/modules/assets/data/get-register-access";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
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

/** The settings that are set once, so they stay out of the way of the registers. */
function LessUsedSettings({ access }: { access: AssetAccess }) {
  const links = [
    ...(access.canEverywhere("configure_categories")
      ? [
          { href: "/assets/setup?view=categories", label: "Details asked for each kind of equipment" },
          { href: "/assets/setup/lists", label: "Usage and ownership" },
        ]
      : []),
    ...(access.canEverywhere("edit") ? [{ href: "/assets/setup/names", label: "Model names" }] : []),
    ...(access.capabilities.can("inventory.items.manage")
      ? [
          { href: "/assets/inventory/settings", label: "Kinds of supplies" },
          { href: "/assets/inventory/settings/units", label: "Units" },
          { href: "/assets/inventory/settings/suppliers", label: "Suppliers" },
          { href: "/assets/inventory/settings/stock-locations", label: "Store rooms" },
          { href: "/assets/inventory/settings/levels", label: "When to reorder" },
          { href: "/assets/inventory/settings/kits", label: "Starter kits" },
          { href: "/assets/inventory/settings/fields", label: "Extra details for supplies" },
        ]
      : []),
  ];
  if (links.length === 0) return null;
  return (
    <details className="rounded-lg border border-border/70" data-testid="register-less-used">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Less used settings</summary>
      <ul className="grid gap-x-6 border-t border-border/70 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="inline-flex min-h-9 items-center underline underline-offset-2">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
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

  const [registers, kinds, rows, options] = await Promise.all([
    getRegisterAccess(access),
    getRegisterKinds(access),
    listAssetGrants(access.organizationId),
    getAssetGrantOptions(access.organizationId),
  ]);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Registers and who manages them"
        description="What belongs to each register, how it is tracked and who looks after it."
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

      <RegisterAccessBoard view={registers} kinds={kinds} />

      <LessUsedSettings access={access} />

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
