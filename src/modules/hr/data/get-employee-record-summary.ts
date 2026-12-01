import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { getProfilePhotoSrc } from "@/src/modules/hr/data/profile-photo";
import {
  getSelfServiceProfileExtras,
  type SelfServiceSupervisorSummary,
} from "@/src/modules/hr/data/get-self-service-profile-extras";
import { VACATION_LEAVE_TYPE_CODE } from "@/src/modules/hr/lib/vacation-forfeiture";

/** Request-cached: chrome and the Overview body share one load. */
export const getCachedProfileExtras = cache(getSelfServiceProfileExtras);

export type EmployeeRecordSummary = {
  id: string;
  organizationId: string;
  workEmail: string | null;
  phone: string | null;
  employmentType: string;
  employmentStatus: string;
  workforceCategory: string;
  hireDate: Date;
  photoSrc: string | null;
  supervisor: SelfServiceSupervisorSummary | null;
  vacation: { available: number; entitlement: number } | null;
};

/**
 * Read-only data for the record band chips and summary rail (contact, job,
 * hire date, manager, vacation). Nothing here is written.
 */
export const getEmployeeRecordSummary = cache(
  async (
    employeeId: string,
    includeLeave: boolean,
  ): Promise<EmployeeRecordSummary | null> => {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        organizationId: true,
        workEmail: true,
        phone: true,
        employmentType: true,
        employmentStatus: true,
        workforceCategory: true,
        hireDate: true,
      },
    });
    if (!employee) return null;

    const [photoSrc, extras] = await Promise.all([
      getProfilePhotoSrc(employeeId),
      getCachedProfileExtras(employeeId),
    ]);

    const vacationRow = includeLeave
      ? extras.leaveBalances.find(
          (row) => row.leaveTypeCode === VACATION_LEAVE_TYPE_CODE,
        )
      : undefined;

    return {
      ...employee,
      photoSrc,
      supervisor: extras.supervisor,
      vacation: vacationRow
        ? {
            available: Number(vacationRow.availableBalance),
            entitlement: Number(vacationRow.entitlement),
          }
        : null,
    };
  },
);
