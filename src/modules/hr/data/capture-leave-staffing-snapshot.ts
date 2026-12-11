import { Prisma } from "@/generated/prisma/client";
import { getLeaveOverlapHints } from "@/src/modules/hr/data/get-leave-calendar";
import { buildStaffingSnapshot } from "@/src/modules/hr/lib/leave-staffing-snapshot";

/** Freeze the department overlap an officer saw. Failures do not block the decision. */
export async function captureLeaveStaffingSnapshot(input: {
  employeeId: string;
  organizationId: string;
  startDate: Date;
  endDate: Date;
  excludeRequestId: string;
}): Promise<Prisma.InputJsonValue | undefined> {
  try {
    const hints = await getLeaveOverlapHints({
      employeeId: input.employeeId,
      organizationId: input.organizationId,
      startDate: input.startDate.toISOString().slice(0, 10),
      endDate: input.endDate.toISOString().slice(0, 10),
      excludeRequestId: input.excludeRequestId,
    });

    return buildStaffingSnapshot({
      capturedAt: new Date().toISOString(),
      overlaps: hints.map((hint) => ({
        employeeName: hint.employeeName,
        status: hint.status,
        startDate: hint.startDate,
        endDate: hint.endDate,
      })),
    }) as Prisma.InputJsonValue;
  } catch (error) {
    console.error("[leave-staffing-snapshot] capture failed:", error);
    return undefined;
  }
}
