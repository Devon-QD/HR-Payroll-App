import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import {
  boardMemberRecordHref,
  isBoardMember,
} from "@/src/modules/hr/lib/staff-only";

/**
 * Board members are payroll-only: their record lives at Payroll → Board
 * members. HR record pages call this first and send Board members there.
 * (Engagement contract pages and the edit form stay reachable from the
 * Board record for whoever maintains the payee.)
 */
export async function redirectBoardMemberRecord(
  employeeId: string,
  /** Board record tab to land on (e.g. "/assets"); default the Payroll tab. */
  section: "" | "/assets" = "",
): Promise<void> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { workforceCategory: true },
  });

  if (employee && isBoardMember(employee.workforceCategory)) {
    redirect(`${boardMemberRecordHref(employeeId)}${section}`);
  }
}
