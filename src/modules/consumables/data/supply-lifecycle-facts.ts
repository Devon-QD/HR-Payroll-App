import "server-only";

import { prisma } from "@/lib/prisma";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";

/**
 * Starter supplies: while someone is joining (an onboarding case is open) and
 * the organisation has a kit for new starters, met once any such kit has been
 * issued to them. Optional: it never holds anything back.
 */
export async function loadSupplyFacts(subject: LifecycleSubject): Promise<RequirementFact[]> {
  if (subject.leaving || !(await isFeatureEnabled("assets"))) return [];
  const [joining, kits] = await Promise.all([
    prisma.employeeOnboardingCase.findFirst({
      where: { organizationId: subject.organizationId, employeeId: subject.employeeId, status: { in: ["OPEN", "READY"] } },
      select: { id: true },
    }),
    prisma.consumableKit.findMany({
      where: { organizationId: subject.organizationId, isActive: true, forNewStarters: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  if (!joining || kits.length === 0) return [];
  const issued = await prisma.consumableMovement.findFirst({
    where: { organizationId: subject.organizationId, employeeId: subject.employeeId, kind: "ISSUE", kitId: { in: kits.map((k) => k.id) } },
    orderBy: { occurredAt: "desc" },
    select: { occurredAt: true, kit: { select: { name: true } } },
  });
  return [
    {
      key: "supplies:starter_kit",
      area: "ASSETS",
      label: "Starter supplies handed out",
      state: issued ? "MET" : "OUTSTANDING",
      reason: issued ? `${issued.kit?.name ?? "Kit"} issued.` : `${kits[0].name} not issued yet.`,
      gates: [],
      waitingOn: "ADMINISTRATION",
      href: issued ? null : `/assets/consumables?issueTo=${subject.employeeId}&kit=${kits[0].id}`,
    },
  ];
}
