"use server";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getProfilePhotoSrc } from "@/src/modules/hr/data/profile-photo";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getPeopleBelow } from "@/src/core/dashboard/get-team-cards";
import { personPreviewAccess, type PersonPreview } from "@/src/core/dashboard/person-preview-model";

/**
 * The small card shown when you rest on someone's photo on Home. It shows
 * only what the viewer could already see: People records for those who can
 * open them, and their own team for managers (names and dates, never the kind
 * of leave). Anyone else gets nothing, and the photo stays a plain photo.
 */
export async function loadPersonPreview(employeeId: string): Promise<PersonPreview | null> {
  try {
    const [user, capabilities] = await Promise.all([getCurrentUser(), getUserCapabilities()]);
    if (!user || !capabilities || typeof employeeId !== "string" || !employeeId) return null;

    const below = user.employeeId ? (await getPeopleBelow(user.employeeId)).belowIds : [];
    const access = personPreviewAccess({
      viewerEmployeeId: user.employeeId ?? null,
      employeeId,
      canOpenPeople: capabilities.canAny("people.directory.view", "people.manage"),
      canSeeAllLeave: capabilities.canAny("leave.manage", "leave.view_all"),
      isBelowViewer: below.includes(employeeId),
    });
    if (!access.show) return null;

    const today = todayIsoDate();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, organizationId: user.organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        preferredName: true,
        employmentStatus: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
        assignments: {
          where: { isCurrent: true },
          orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
          take: 1,
          select: { position: { select: { title: true } } },
        },
        leaveRequests: access.showAway
          ? {
              where: {
                status: { in: ["APPROVED", "RECEIVED"] },
                startDate: { lte: todayDate },
                endDate: { gte: todayDate },
              },
              orderBy: { endDate: "desc" },
              take: 1,
              select: { endDate: true },
            }
          : false,
      },
    });
    if (!employee) return null;

    const { rows } = user.employeeId ? await getPeopleBelow(user.employeeId) : { rows: [] };
    const managerId = rows.find((row) => row.candidate.id === employeeId)?.managerEmployeeId ?? null;
    const [manager, photoUrl] = await Promise.all([
      managerId
        ? prisma.employee.findFirst({
            where: { id: managerId, organizationId: user.organizationId, ...staffOnlyEmployeeWhere() },
            select: { firstName: true, lastName: true, preferredName: true },
          })
        : null,
      getProfilePhotoSrc(employeeId),
    ]);

    const leave = "leaveRequests" in employee && Array.isArray(employee.leaveRequests) ? employee.leaveRequests[0] : undefined;
    const away = !access.showAway
      ? null
      : leave
        ? { until: leave.endDate.toISOString().slice(0, 10) }
        : employee.employmentStatus === "ON_LEAVE"
          ? { until: null }
          : null;

    return {
      employeeId,
      name: `${employee.preferredName || employee.firstName} ${employee.lastName}`,
      photoUrl: access.showPhoto ? photoUrl : null,
      jobTitle: employee.assignments[0]?.position?.title ?? employee.position?.title ?? null,
      departmentName: employee.department?.name ?? null,
      managerName: manager ? `${manager.preferredName || manager.firstName} ${manager.lastName}` : null,
      away,
      awayKnown: access.showAway,
      today,
      profileHref: access.canOpenProfile ? `/people/employees/${employeeId}` : null,
    };
  } catch {
    return null;
  }
}
