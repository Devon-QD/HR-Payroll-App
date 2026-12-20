import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { CollectiveAgreementsEditor } from "@/src/modules/hr/components/sick-lists-editors";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Collective agreements" };
export const dynamic = "force-dynamic";

/** Settings → People & HR → Collective agreements: what a contract can fall under. */
export default async function CollectiveAgreementsPage() {
  await requirePeopleManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const rows = await prisma.collectiveAgreement.findMany({
    where: { organizationId },
    orderBy: { name: "asc" },
    include: { _count: { select: { contracts: true } } },
  });
  return (
    <SettingsSectionChrome
      title="Collective agreements"
      description="Agreements a contract can fall under. Name one on the contract; sick leave policies can be set for the people under an agreement."
    >
      <section className="rounded-xl border border-border bg-card p-5">
        <CollectiveAgreementsEditor
          rows={rows.map((row) => ({ id: row.id, name: row.name, code: row.code, description: row.description, isActive: row.isActive, contractCount: row._count.contracts }))}
        />
      </section>
    </SettingsSectionChrome>
  );
}
