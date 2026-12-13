import { prisma } from "@/lib/prisma";
import { reconcileCase } from "@/src/modules/hr/services/lifecycle-tasks";
import { tellExitNews } from "@/src/modules/hr/services/exit-news";

/**
 * Equipment changed hands, so any open exit it touches is brought up to date
 * now. The scheduled pass does the same, so a failure here never undoes the
 * equipment change.
 */
export async function refreshExits(organizationId: string, of: { assetId: string; employeeIds: (string | null | undefined)[] }): Promise<void> {
  try {
    const cases = await prisma.employeeOffboardingCase.findMany({
      where: { organizationId, status: { in: ["OPEN", "CLEARED"] }, OR: [{ employeeId: { in: of.employeeIds.filter((id) => id != null) } }, { equipment: { some: { assetId: of.assetId } } }] },
      select: { id: true },
    });
    for (const { id } of cases) await reconcileCase("offboarding", id);
    if (cases.length) await tellExitNews();
  } catch (error) {
    console.error("[exit] not brought up to date yet:", error);
  }
}
