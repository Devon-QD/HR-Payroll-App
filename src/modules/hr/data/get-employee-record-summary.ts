import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { getProfilePhotoSrc } from "@/src/modules/hr/data/profile-photo";
import { profilePhotoMaxUploadBytes } from "@/src/modules/hr/lib/profile-photo";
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
  /** Largest photo upload (server setting), for the photo cropper. */
  photoMaxUploadBytes: number;
  supervisor: SelfServiceSupervisorSummary | null;
  vacation: { available: number; entitlement: number } | null;
  sick: { available: number; entitlement: number } | null;
};

function isSickBalance(row: { leaveTypeCode: string; leaveTypeName: string }) {
  return (
    /^SICK|^SL$/i.test(row.leaveTypeCode) || /\bsick\b/i.test(row.leaveTypeName)
  );
}

/**
 * Read-only data for the record band chips and summary rail (contact, job,
 * hire date, manager, vacation and sick balances). Nothing here is written.
 */
export const getEmployeeRecordSummary = cache(
  async (
    employeeId: string,
    includeLeave: boolean,
  ): Promise<EmployeeRecordSummary | null> => {
    // The row, photo and extras need only the id: load them together.
    const [employee, photoSrc, extras] = await Promise.all([
      prisma.employee.findUnique({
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
      }),
      getProfilePhotoSrc(employeeId),
      getCachedProfileExtras(employeeId),
    ]);
    if (!employee) return null;

    const vacationRow = includeLeave
      ? extras.leaveBalances.find(
          (row) => row.leaveTypeCode === VACATION_LEAVE_TYPE_CODE,
        )
      : undefined;

    const sickRow = includeLeave
      ? extras.leaveBalances.find(isSickBalance)
      : undefined;

    return {
      ...employee,
      photoSrc,
      photoMaxUploadBytes: profilePhotoMaxUploadBytes(),
      supervisor: extras.supervisor,
      vacation: vacationRow
        ? {
            available: Number(vacationRow.availableBalance),
            entitlement: Number(vacationRow.entitlement),
          }
        : null,
      sick: sickRow
        ? {
            available: Number(sickRow.availableBalance),
            entitlement: Number(sickRow.entitlement),
          }
        : null,
    };
  },
);
