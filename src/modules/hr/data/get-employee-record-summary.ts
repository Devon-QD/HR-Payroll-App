import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getProfileAssignments } from "@/src/modules/hr/data/get-leave-terms";
import { getProfilePhotoSrc } from "@/src/modules/hr/data/profile-photo";
import { leaveTermsOn } from "@/src/modules/hr/lib/employment-profile";
import { profilePhotoMaxUploadBytes } from "@/src/modules/hr/lib/profile-photo";
import {
  getSelfServiceProfileExtras,
  type SelfServiceSupervisorSummary,
} from "@/src/modules/hr/data/get-self-service-profile-extras";
import { VACATION_LEAVE_TYPE_CODE } from "@/src/modules/hr/lib/vacation-forfeiture";

/** Request-cached: chrome and the Overview body share one load. */
export const getCachedProfileExtras = cache(getSelfServiceProfileExtras);

/** `label` is the name the person's employment profile gives this leave, if any. */
type LeaveFact = { available: number; entitlement: number; label: string | null };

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
  vacation: LeaveFact | null;
  sick: LeaveFact | null;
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
    const [employee, photoSrc, extras, profileAssignments] = await Promise.all([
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
      includeLeave ? getProfileAssignments(employeeId) : [],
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

    const offered = leaveTermsOn(profileAssignments, todayIsoDate())?.offered;

    return {
      ...employee,
      photoSrc,
      photoMaxUploadBytes: profilePhotoMaxUploadBytes(),
      supervisor: extras.supervisor,
      vacation: vacationRow
        ? {
            available: Number(vacationRow.availableBalance),
            entitlement: Number(vacationRow.entitlement),
            label: offered?.get(vacationRow.leaveTypeId)?.displayName ?? null,
          }
        : null,
      sick: sickRow
        ? {
            available: Number(sickRow.availableBalance),
            entitlement: Number(sickRow.entitlement),
            label: offered?.get(sickRow.leaveTypeId)?.displayName ?? null,
          }
        : null,
    };
  },
);
