import type { Prisma } from "@/generated/prisma/client";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  JobDescriptionOrgPlacementError,
  normalizeSubDepartmentId,
  proposeReportingLinesForOrgPlacement,
  snapshotOrgNarrative,
  type JobDescriptionOrgNarrativeSnapshot,
  type JobDescriptionOrgPlacementInput,
} from "@/src/modules/hr/lib/job-description-org-placement";

type ApplyJobDescriptionOrgPlacementInput = {
  actorUserId: string;
  metadata: AuditRequestMetadata;
  placement: JobDescriptionOrgPlacementInput;
  submittedPositionUpdatedAt: string;
};

export async function applyJobDescriptionOrgPlacement(
  transaction: Prisma.TransactionClient,
  input: ApplyJobDescriptionOrgPlacementInput,
): Promise<JobDescriptionOrgNarrativeSnapshot> {
  const position = await transaction.position.findUnique({
    where: {
      id: input.placement.positionId,
    },
    select: {
      id: true,
      title: true,
      departmentId: true,
      subDepartmentId: true,
      reportsToPositionId: true,
      headOfDepartmentPositionId: true,
      updatedAt: true,
      department: {
        select: {
          name: true,
          organizationId: true,
        },
      },
      reportsToPosition: {
        select: {
          title: true,
        },
      },
    },
  });

  if (!position) {
    throw new JobDescriptionOrgPlacementError("The position no longer exists.");
  }

  if (position.updatedAt.toISOString() !== input.submittedPositionUpdatedAt) {
    throw new JobDescriptionOrgPlacementError("POSITION_CONFLICT");
  }

  if (!input.placement.departmentId) {
    throw new JobDescriptionOrgPlacementError("Select a department.");
  }

  const organizationId = position.department.organizationId;
  const departmentId = input.placement.departmentId;
  const subDepartmentId = normalizeSubDepartmentId(
    departmentId,
    input.placement.subDepartmentId,
  );
  const reportsToPositionId = input.placement.reportsToPositionId;
  const headOfDepartmentPositionId = input.placement.headOfDepartmentPositionId;
  const supervisedPositionIds = [
    ...new Set(input.placement.supervisedPositionIds),
  ];

  const department = await transaction.department.findFirst({
    where: {
      id: departmentId,
      organizationId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!department) {
    throw new JobDescriptionOrgPlacementError(
      "The selected department is invalid.",
    );
  }

  if (subDepartmentId) {
    const subDepartment = await transaction.department.findFirst({
      where: {
        id: subDepartmentId,
        organizationId,
      },
      select: {
        id: true,
      },
    });

    if (!subDepartment) {
      throw new JobDescriptionOrgPlacementError(
        "The selected sub-department is invalid.",
      );
    }
  }

  const relatedPositionIds = [
    ...new Set(
      [
        reportsToPositionId,
        headOfDepartmentPositionId,
        ...supervisedPositionIds,
      ].filter((id): id is string => Boolean(id)),
    ),
  ];

  const relatedPositions =
    relatedPositionIds.length > 0
      ? await transaction.position.findMany({
          where: {
            id: {
              in: relatedPositionIds,
            },
            department: {
              organizationId,
            },
          },
          select: {
            id: true,
            title: true,
            department: {
              select: {
                name: true,
              },
            },
          },
        })
      : [];

  if (relatedPositions.length !== relatedPositionIds.length) {
    throw new JobDescriptionOrgPlacementError(
      "One or more selected roles are invalid.",
    );
  }

  const relatedById = new Map(
    relatedPositions.map((item) => [item.id, item]),
  );

  if (departmentId !== position.departmentId) {
    const duplicate = await transaction.position.findFirst({
      where: {
        departmentId,
        id: {
          not: position.id,
        },
        title: {
          equals: position.title,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw new JobDescriptionOrgPlacementError(
        "A position with this title already exists in the selected department.",
      );
    }
  }

  const currentEdges = await transaction.position.findMany({
    where: {
      department: {
        organizationId,
      },
    },
    select: {
      id: true,
      reportsToPositionId: true,
    },
  });

  const proposed = proposeReportingLinesForOrgPlacement({
    positionId: position.id,
    reportsToPositionId,
    supervisedPositionIds,
    current: currentEdges,
  });

  if (!proposed.ok) {
    throw new JobDescriptionOrgPlacementError(proposed.message);
  }

  const reportingChanges = [...proposed.next.entries()].filter(
    ([id, nextReportsTo]) => {
      const currentReportsTo =
        currentEdges.find((edge) => edge.id === id)?.reportsToPositionId ??
        null;
      return currentReportsTo !== nextReportsTo;
    },
  );

  const nextReportsToForPosition = proposed.next.get(position.id) ?? null;

  await transaction.position.update({
    where: {
      id: position.id,
    },
    data: {
      departmentId,
      subDepartmentId,
      reportsToPositionId: nextReportsToForPosition,
      headOfDepartmentPositionId,
    },
  });

  for (const [id, nextReportsTo] of reportingChanges) {
    if (id === position.id) {
      continue;
    }

    await transaction.position.update({
      where: {
        id,
      },
      data: {
        reportsToPositionId: nextReportsTo,
      },
    });
  }

  if (departmentId !== position.departmentId) {
    await transaction.employeeAssignment.updateMany({
      where: {
        positionId: position.id,
        isCurrent: true,
      },
      data: {
        departmentId,
      },
    });

    await transaction.employee.updateMany({
      where: {
        positionId: position.id,
      },
      data: {
        departmentId,
      },
    });
  }

  const reportsTo = reportsToPositionId
    ? relatedById.get(reportsToPositionId)
    : null;
  const headOfDepartment = headOfDepartmentPositionId
    ? relatedById.get(headOfDepartmentPositionId)
    : null;
  const subDepartmentName = subDepartmentId
    ? (
        await transaction.department.findUnique({
          where: {
            id: subDepartmentId,
          },
          select: {
            name: true,
          },
        })
      )?.name ?? null
    : null;

  const supervisedTitles = supervisedPositionIds
    .map((id) => relatedById.get(id)?.title ?? null)
    .filter((title): title is string => Boolean(title));

  const snapshot = snapshotOrgNarrative({
    departmentName: department.name,
    subDepartmentName,
    reportsToTitle: reportsTo?.title ?? null,
    reportsToDepartmentName: reportsTo?.department.name ?? null,
    headOfDepartmentTitle: headOfDepartment?.title ?? null,
    headOfDepartmentDepartmentName:
      headOfDepartment?.department.name ?? null,
    supervisedTitles,
  });

  await transaction.auditEvent.create({
    data: {
      userId: input.actorUserId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "PositionOrgPlacement",
      entityId: position.id,
      description: `Updated organisation placement for ${position.title}.`,
      oldValues: {
        departmentId: position.departmentId,
        departmentName: position.department.name,
        subDepartmentId: position.subDepartmentId,
        reportsToPositionId: position.reportsToPositionId,
        reportsToPositionTitle: position.reportsToPosition?.title ?? null,
        headOfDepartmentPositionId: position.headOfDepartmentPositionId,
      },
      newValues: {
        departmentId,
        departmentName: department.name,
        subDepartmentId,
        reportsToPositionId: nextReportsToForPosition,
        headOfDepartmentPositionId,
        supervisedPositionIds,
        reportsTo: snapshot.reportsTo,
        headOfDepartment: snapshot.headOfDepartment,
        subDepartment: snapshot.subDepartment,
      },
      ipAddress: input.metadata.ipAddress,
      userAgent: input.metadata.userAgent,
      clientHostName: input.metadata.clientHostName,
    },
  });

  return snapshot;
}
