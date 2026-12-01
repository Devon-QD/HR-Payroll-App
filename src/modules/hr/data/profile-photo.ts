import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  PROFILE_PHOTO_SELF_SERVICE_SETTING,
  profilePhotoUrl,
} from "@/src/modules/hr/lib/profile-photo-shared";

/** Photo URL for one employee, or null when no photo is set. */
export const getProfilePhotoSrc = cache(
  async (employeeId: string): Promise<string | null> => {
    const row = await prisma.employeeProfilePhoto.findUnique({
      where: { employeeId },
      select: { storedFileId: true },
    });
    return row ? profilePhotoUrl(employeeId, row.storedFileId) : null;
  },
);

/** Photo URLs for many employees (people list avatars) in one query. */
export async function getProfilePhotoSrcMap(
  employeeIds: string[],
): Promise<Map<string, string>> {
  if (employeeIds.length === 0) return new Map();
  const rows = await prisma.employeeProfilePhoto.findMany({
    where: { employeeId: { in: employeeIds } },
    select: { employeeId: true, storedFileId: true },
  });
  return new Map(
    rows.map((row) => [
      row.employeeId,
      profilePhotoUrl(row.employeeId, row.storedFileId),
    ]),
  );
}

/** Organisation setting; missing or anything but `true` means off. */
export const isSelfServicePhotoEnabled = cache(
  async (organizationId: string): Promise<boolean> => {
    const row = await prisma.domainSetting.findUnique({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: PROFILE_PHOTO_SELF_SERVICE_SETTING,
        },
      },
      select: { value: true, status: true },
    });
    return row?.status === "ACTIVE" && row.value === true;
  },
);

/**
 * Who may upload / replace / remove an employee's photo: HR with
 * people.manage, or the employee themself when the organisation allows it.
 * Board members are payroll-only records, so HR photo changes are not
 * offered on them (the caller passes `isBoardMember`).
 */
export async function canChangeProfilePhoto(input: {
  capabilities: UserCapabilities;
  employeeId: string;
  organizationId: string;
  isBoardMember?: boolean;
}): Promise<boolean> {
  const { capabilities, employeeId } = input;
  if (capabilities.employeeId === employeeId) {
    if (capabilities.can("people.manage")) return true;
    return isSelfServicePhotoEnabled(input.organizationId);
  }
  if (input.isBoardMember) return false;
  return capabilities.can("people.manage");
}

/** Who may see a photo: the person, or anyone who can open People records. */
export function canViewProfilePhoto(
  capabilities: Pick<UserCapabilities, "employeeId" | "can">,
  employeeId: string,
): boolean {
  return (
    capabilities.employeeId === employeeId ||
    capabilities.can("people.directory.view") ||
    capabilities.can("people.manage")
  );
}
