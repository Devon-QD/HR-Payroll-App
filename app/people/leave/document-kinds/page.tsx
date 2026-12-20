import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveDocumentKindsEditor } from "@/src/modules/hr/components/leave-document-kinds-editor";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Leave documents" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Leave documents: the documents a leave type's rules can ask for. */
export default async function LeaveDocumentKindsPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;

  const kinds = await prisma.leaveDocumentKind.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, description: true, isActive: true, rules: { select: { leaveType: { select: { name: true } } } } },
  });

  return (
    <SettingsSectionChrome
      title="Leave documents"
      description="The documents a leave type can ask for, such as a medical certificate. Choose them on each leave type's document rules."
    >
      <section className="rounded-xl border border-border bg-card p-5">
        <LeaveDocumentKindsEditor
          kinds={kinds.map((kind) => ({
            id: kind.id,
            name: kind.name,
            description: kind.description,
            isActive: kind.isActive,
            usedBy: [...new Set(kind.rules.map((rule) => rule.leaveType.name))],
          }))}
        />
      </section>
    </SettingsSectionChrome>
  );
}
