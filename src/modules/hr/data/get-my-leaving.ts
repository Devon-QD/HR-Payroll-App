import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isOutstanding, staysInOffice } from "@/src/modules/assets/lib/exit-assets";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";

export type MyLeaving = { lastWorkingDate: string | null; accessEndsOn: string | null; items: { id: string; number: string; name: string; done: boolean; note: string }[] };

/**
 * A leaver's own part, only once HR has chosen to show it. Never the reason,
 * the notes, the other tasks or anybody's exception.
 */
export async function getMyLeaving(employeeId: string): Promise<MyLeaving | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const row = await prisma.employeeOffboardingCase.findFirst({
    where: { employeeId, organizationId, status: { in: ["OPEN", "CLEARED"] }, sharedWithEmployee: true },
    select: { id: true, organizationId: true, employeeId: true, openedAt: true, lastWorkingDate: true, accessEndsOn: true, accessClosedAt: true },
  });
  if (!row) return null;
  const items = await readExitAssets(prisma, row);
  return {
    lastWorkingDate: row.lastWorkingDate?.toISOString().slice(0, 10) ?? null,
    accessEndsOn: row.accessClosedAt ? null : (row.accessEndsOn?.toISOString().slice(0, 10) ?? null),
    items: items.map((i) => ({
      id: i.assetId, number: i.assetNumber, name: i.name, done: !isOutstanding(i.state) || i.state === "CHECKING",
      note: i.state === "OPEN" ? (staysInOffice(i.category) ? "Leave it in the office" : "To bring back") : i.state === "MISSING" ? "Recorded as missing" : i.state === "CHECKING" || i.state === "CLEARED" ? "Returned" : "Settled with HR",
    })),
  };
}
