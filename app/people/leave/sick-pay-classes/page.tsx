import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickPayClassesEditor } from "@/src/modules/hr/components/sick-lists-editors";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Sick pay classes" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Sick pay classes: how a sick day past the ordinary entitlement is paid. */
export default async function SickPayClassesPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const rows = await prisma.sickPayClass.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { stages: { select: { version: { select: { policy: { select: { name: true } } } } } } },
  });
  return (
    <SettingsSectionChrome
      title="Sick pay classes"
      description="How a sick day beyond the ordinary sick leave is paid: full, half, none, or NIS with a top-up. Sick leave policies choose from this list for each stage."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <SickPayClassesEditor
          rows={rows.map((row) => ({
            id: row.id,
            name: row.name,
            colour: row.colour,
            payPercent: Number(row.payPercent),
            nisSupported: row.nisSupported,
            topUpToPercent: row.topUpToPercent == null ? null : Number(row.topUpToPercent),
            countsAsService: row.countsAsService,
            isActive: row.isActive,
            usedBy: [...new Set(row.stages.map((stage) => stage.version.policy.name))],
          }))}
        />
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">
          Pay % is the share of normal pay. NIS-supported days expect an NIS sickness claim; a top-up pays the difference
          between the confirmed benefit and the % you set. Nothing here changes pay until a sick leave policy uses it.
        </p>
      </section>
    </SettingsSectionChrome>
  );
}
