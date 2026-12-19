"use server";

import { revalidatePath } from "next/cache";

import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { parsePositionSystemRoleCode } from "@/src/modules/auth/lib/position-system-roles";
import { syncEmployeeAccessRoles } from "@/src/modules/auth/services/provision-employee-user";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  parseDepartmentStructure,
  recordDepartmentRename,
} from "@/src/modules/hr/lib/department-structure";
import {
  composePositionTitle,
  isPositionAuthority,
  type PositionAuthority,
} from "@/src/modules/hr/lib/position-authority";

export type StructureFormState = {
  status: "idle" | "success" | "error" | "conflict";
  message: string;
  entityId?: string;
  createdEntity?: {
    id: string;
    /** Position title when creating a position. */
    title?: string;
    /** Department name when creating a department. */
    name?: string;
    departmentId?: string;
  };
  fieldErrors?: {
    name?: string;
    code?: string;
  };
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function positionFromForm(
  formData: FormData,
):
  | { ok: true; title: string; authority: PositionAuthority }
  | { ok: false; message: string } {
  const authorityRaw = textValue(formData, "authority") || "NONE";
  if (!isPositionAuthority(authorityRaw)) {
    return { ok: false, message: "Choose a position authority." };
  }

  const role = textValue(formData, "role") || textValue(formData, "title");
  if (
    (authorityRaw === "NONE" ||
      authorityRaw === "JUNIOR" ||
      authorityRaw === "SENIOR") &&
    role.length < 2
  ) {
    return {
      ok: false,
      message: "Enter the position, such as ICT Officer or Clerical Assistant.",
    };
  }

  return {
    ok: true,
    title: composePositionTitle(authorityRaw, role),
    authority: authorityRaw,
  };
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

async function findDepartmentNameConflict(input: {
  organizationId: string;
  name: string;
  excludeId?: string;
}): Promise<boolean> {
  const duplicate = await prisma.department.findFirst({
    where: {
      organizationId: input.organizationId,
      ...(input.excludeId
        ? {
            id: {
              not: input.excludeId,
            },
          }
        : {}),
      name: {
        equals: input.name,
        mode: "insensitive",
      },
    },
    select: {
      id: true,
    },
  });

  return Boolean(duplicate);
}

async function findDepartmentCodeConflict(input: {
  organizationId: string;
  code: string;
  excludeId?: string;
}): Promise<boolean> {
  const duplicate = await prisma.department.findFirst({
    where: {
      organizationId: input.organizationId,
      ...(input.excludeId
        ? {
            id: {
              not: input.excludeId,
            },
          }
        : {}),
      code: {
        equals: input.code,
        mode: "insensitive",
      },
    },
    select: {
      id: true,
    },
  });

  return Boolean(duplicate);
}

export async function createDepartment(
  _previousState: StructureFormState,
  formData: FormData,
): Promise<StructureFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const name = textValue(formData, "name");
  const code = nullableText(formData, "code");
  const description = nullableText(formData, "description");

  if (name.length < 2) {
    return {
      status: "error",
      message: "Department name must contain at least two characters.",
      fieldErrors: {
        name: "Department name must contain at least two characters.",
      },
    };
  }

  try {
    const sessionOrganizationId = await getSessionOrganizationId();
    const organization = sessionOrganizationId
      ? { id: sessionOrganizationId }
      : null;

    if (!organization) {
      return {
        status: "error",
        message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
      };
    }

    const fieldErrors: NonNullable<StructureFormState["fieldErrors"]> = {};

    if (
      await findDepartmentNameConflict({
        organizationId: organization.id,
        name,
      })
    ) {
      fieldErrors.name = "A department with this name already exists.";
    }

    if (
      code &&
      (await findDepartmentCodeConflict({
        organizationId: organization.id,
        code,
      }))
    ) {
      fieldErrors.code = "A department with this code already exists.";
    }

    if (fieldErrors.name || fieldErrors.code) {
      return {
        status: "error",
        message:
          fieldErrors.name ??
          fieldErrors.code ??
          "A department with these details already exists.",
        fieldErrors,
      };
    }

    const structure = await parseDepartmentStructure(formData, organization.id, null);
    if (!structure.ok) {
      return { status: "error", message: structure.message };
    }

    const metadata = await getAuditRequestMetadata(formData);

    const department = await prisma.$transaction(async (transaction) => {
      const created = await transaction.department.create({
        data: {
          organizationId: organization.id,
          name,
          code,
          description,
          isActive: true,
          ...structure.values,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "CREATE",
          entityType: "Department",
          entityId: created.id,
          description: `Created department ${created.name}.`,
          newValues: {
            name: created.name,
            code: created.code,
            description: created.description,
            isActive: created.isActive,
            parentId: created.parentId,
            kind: created.kind,
            costCentre: created.costCentre,
            budgetRef: created.budgetRef,
            managerPositionId: created.managerPositionId,
            minimumOnDuty: created.minimumOnDuty,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return created;
    });

    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath("/people/employees", "layout");

    return {
      status: "success",
      message: "Department created successfully.",
      entityId: department.id,
      createdEntity: {
        id: department.id,
        name: department.name,
      },
    };
  } catch (error: unknown) {
    console.error("Unable to create department:", error);

    if (isUniqueConstraintError(error)) {
      return {
        status: "error",
        message: "A department with this name or code already exists.",
        fieldErrors: {
          name: "A department with this name already exists.",
        },
      };
    }

    return {
      status: "error",
      message: "The department could not be created.",
    };
  }
}

export async function updateDepartment(
  _previousState: StructureFormState,
  formData: FormData,
): Promise<StructureFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const id = textValue(formData, "id");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const name = textValue(formData, "name");
  const code = nullableText(formData, "code");
  const description = nullableText(formData, "description");
  const isActive = formData.get("isActive") === "on";

  if (!id || !submittedUpdatedAt || name.length < 2) {
    return {
      status: "error",
      message: "The department information is incomplete.",
      fieldErrors:
        name.length < 2
          ? {
              name: "Department name must contain at least two characters.",
            }
          : undefined,
    };
  }

  try {
    const current = await prisma.department.findUnique({
      where: {
        id,
      },
    });

    if (!current) {
      return {
        status: "error",
        message: "The department no longer exists.",
      };
    }

    if (current.updatedAt.toISOString() !== submittedUpdatedAt) {
      return {
        status: "conflict",
        message:
          "This department was updated elsewhere. Refresh the page before saving.",
      };
    }

    const fieldErrors: NonNullable<StructureFormState["fieldErrors"]> = {};

    if (
      await findDepartmentNameConflict({
        organizationId: current.organizationId,
        name,
        excludeId: id,
      })
    ) {
      fieldErrors.name = "A department with this name already exists.";
    }

    if (
      code &&
      (await findDepartmentCodeConflict({
        organizationId: current.organizationId,
        code,
        excludeId: id,
      }))
    ) {
      fieldErrors.code = "A department with this code already exists.";
    }

    if (fieldErrors.name || fieldErrors.code) {
      return {
        status: "error",
        message:
          fieldErrors.name ??
          fieldErrors.code ??
          "A department with these details already exists.",
        fieldErrors,
      };
    }

    const structure = await parseDepartmentStructure(formData, current.organizationId, id);
    if (!structure.ok) {
      return { status: "error", message: structure.message };
    }

    const metadata = await getAuditRequestMetadata(formData);

    const result = await prisma.$transaction(async (transaction) => {
      const updateResult = await transaction.department.updateMany({
        where: {
          id,
          updatedAt: current.updatedAt,
        },
        data: {
          name,
          code,
          description,
          isActive,
          ...structure.values,
        },
      });

      if (updateResult.count !== 1) {
        return false;
      }

      // The department keeps its id; its earlier name and code stay findable.
      await recordDepartmentRename(transaction, {
        departmentId: id,
        createdAt: current.createdAt,
        before: { name: current.name, code: current.code },
        after: { name, code },
        userId: actor.actor.userId,
      });

      const updated = await transaction.department.findUniqueOrThrow({
        where: {
          id,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "Department",
          entityId: updated.id,
          description: `Updated department ${updated.name}.`,
          oldValues: {
            name: current.name,
            code: current.code,
            description: current.description,
            isActive: current.isActive,
            parentId: current.parentId,
            kind: current.kind,
            costCentre: current.costCentre,
            budgetRef: current.budgetRef,
            managerPositionId: current.managerPositionId,
            minimumOnDuty: current.minimumOnDuty,
          },
          newValues: {
            name: updated.name,
            code: updated.code,
            description: updated.description,
            isActive: updated.isActive,
            parentId: updated.parentId,
            kind: updated.kind,
            costCentre: updated.costCentre,
            budgetRef: updated.budgetRef,
            managerPositionId: updated.managerPositionId,
            minimumOnDuty: updated.minimumOnDuty,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return true;
    });

    if (!result) {
      return {
        status: "conflict",
        message:
          "This department changed while it was being saved. Refresh the page.",
      };
    }

    await recheckAfterStructureChange(await getSessionOrganizationId());
    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath(`/people/structure/departments/${id}`);
    revalidatePath(`/people/structure/departments/${id}/edit`);

    return {
      status: "success",
      message: "Department updated successfully.",
      entityId: id,
    };
  } catch (error: unknown) {
    console.error("Unable to update department:", error);

    if (isUniqueConstraintError(error)) {
      return {
        status: "error",
        message: "A department with this name or code already exists.",
        fieldErrors: {
          name: "A department with this name already exists.",
        },
      };
    }

    return {
      status: "error",
      message: "The department could not be updated.",
    };
  }
}

export async function createPosition(
  _previousState: StructureFormState,
  formData: FormData,
): Promise<StructureFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const departmentId = textValue(formData, "departmentId");
  const named = positionFromForm(formData);
  const code = nullableText(formData, "code");
  const description = nullableText(formData, "description");
  const systemRoleParsed = parsePositionSystemRoleCode(
    nullableText(formData, "systemRoleCode"),
  );

  if (!systemRoleParsed.ok) {
    return {
      status: "error",
      message: systemRoleParsed.message,
    };
  }

  const systemRoleCode = systemRoleParsed.code;

  if (!named.ok) {
    return { status: "error", message: named.message };
  }

  const title = named.title;
  const authority = named.authority;
  const reportsToPositionId = nullableText(formData, "reportsToPositionId");

  if (!departmentId) {
    return {
      status: "error",
      message: "Select a department and enter a valid title.",
    };
  }

  try {
    const department = await prisma.department.findUnique({
      where: {
        id: departmentId,
      },
      select: {
        id: true,
        name: true,
        organizationId: true,
      },
    });

    if (!department) {
      return {
        status: "error",
        message: "The selected department no longer exists.",
      };
    }

    const duplicate = await prisma.position.findFirst({
      where: {
        departmentId,
        title: {
          equals: title,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      return {
        status: "error",
        message: "A position with this title already exists in the department.",
      };
    }

    if (reportsToPositionId) {
      const manager = await prisma.position.findUnique({
        where: { id: reportsToPositionId },
        select: {
          id: true,
          isActive: true,
          department: { select: { organizationId: true } },
        },
      });
      if (
        !manager?.isActive ||
        manager.department.organizationId !== department.organizationId
      ) {
        return {
          status: "error",
          message: "Choose a reporting position in this organization.",
        };
      }
    }

    const metadata = await getAuditRequestMetadata(formData);

    const positionId = await prisma.$transaction(async (transaction) => {
      const position = await transaction.position.create({
        data: {
          departmentId,
          title,
          authority,
          reportsToPositionId,
          code,
          description,
          systemRoleCode,
          isActive: true,
        },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "Position",
        entityId: position.id,
        description: `Created position ${position.title} in ${department.name}.`,
        newValues: {
          departmentId,
          title: position.title,
          authority: position.authority,
          reportsToPositionId: position.reportsToPositionId,
          code: position.code,
          description: position.description,
          systemRoleCode: position.systemRoleCode,
          isActive: position.isActive,
        },
        ...metadata,
      });

      return position.id;
    });

    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath("/people/employees", "layout");

    return {
      status: "success",
      message: "Position created successfully.",
      entityId: positionId,
      createdEntity: {
        id: positionId,
        title,
        departmentId,
      },
    };
  } catch (error: unknown) {
    console.error("Unable to create position:", error);

    return {
      status: "error",
      message: "The position could not be created.",
    };
  }
}

export async function updatePosition(
  _previousState: StructureFormState,
  formData: FormData,
): Promise<StructureFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const id = textValue(formData, "id");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const named = positionFromForm(formData);
  const code = nullableText(formData, "code");
  const description = nullableText(formData, "description");
  const systemRoleParsed = parsePositionSystemRoleCode(
    nullableText(formData, "systemRoleCode"),
  );
  const isActive = formData.get("isActive") === "on";

  if (!systemRoleParsed.ok) {
    return {
      status: "error",
      message: systemRoleParsed.message,
    };
  }

  const systemRoleCode = systemRoleParsed.code;

  if (!named.ok) {
    return { status: "error", message: named.message };
  }

  const title = named.title;
  const authority = named.authority;

  if (!id || !submittedUpdatedAt) {
    return {
      status: "error",
      message: "The position information is incomplete.",
    };
  }

  try {
    const current = await prisma.position.findUnique({
      where: {
        id,
      },
      include: {
        department: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!current) {
      return {
        status: "error",
        message: "The position no longer exists.",
      };
    }

    if (current.updatedAt.toISOString() !== submittedUpdatedAt) {
      return {
        status: "conflict",
        message:
          "This position was updated elsewhere. Refresh the page before saving.",
      };
    }

    // Moving a position to another department: optional, edit forms send the
    // department they show. Left out, the position stays where it is.
    const requestedDepartmentId = textValue(formData, "departmentId");
    const moving =
      requestedDepartmentId.length > 0 &&
      requestedDepartmentId !== current.departmentId;
    let targetDepartment: { id: string; name: string } | null = null;

    if (moving) {
      const currentOrganization = await prisma.department.findUnique({
        where: { id: current.departmentId },
        select: { organizationId: true },
      });
      targetDepartment = await prisma.department.findFirst({
        where: {
          id: requestedDepartmentId,
          organizationId: currentOrganization?.organizationId ?? "",
          isActive: true,
        },
        select: { id: true, name: true },
      });

      if (!targetDepartment) {
        return {
          status: "error",
          message: "Choose an active department in this organisation.",
        };
      }

      if (code) {
        const codeTaken = await prisma.position.findFirst({
          where: {
            departmentId: targetDepartment.id,
            id: { not: id },
            code: { equals: code, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (codeTaken) {
          return {
            status: "error",
            message: `${targetDepartment.name} already has a position with the code ${code}. Change the code, then move it.`,
          };
        }
      }
    }

    const departmentId = targetDepartment?.id ?? current.departmentId;

    // Positions made in Governance may share a title. Editing one of them
    // must not be refused for a title that was already there.
    const duplicate =
      !moving && title.toLowerCase() === current.title.toLowerCase()
        ? null
        : await prisma.position.findFirst({
      where: {
        departmentId,
        id: {
          not: id,
        },
        title: {
          equals: title,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      return {
        status: "error",
        message: moving
          ? `${targetDepartment?.name ?? "That department"} already has a position called ${title}.`
          : "A position with this title already exists in the department.",
      };
    }

    const metadata = await getAuditRequestMetadata(formData);

    const result = await prisma.$transaction(async (transaction) => {
      const updateResult = await transaction.position.updateMany({
        where: {
          id,
          updatedAt: current.updatedAt,
        },
        data: {
          departmentId,
          title,
          authority,
          code,
          description,
          systemRoleCode,
          isActive,
        },
      });

      if (updateResult.count !== 1) {
        return null;
      }

      // An assignment's department always follows its position (the assign
      // service refuses a position outside the department), so the people in
      // it now move with it. Only live seats change: ended assignments keep
      // the department they were in at the time.
      let moved = { assignments: 0, people: 0, plannedChanges: 0 };
      if (moving) {
        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        const assignments = await transaction.employeeAssignment.updateMany({
          where: {
            positionId: id,
            OR: [
              { isCurrent: true },
              { isSecondary: true, OR: [{ endDate: null }, { endDate: { gte: today } }] },
            ],
          },
          data: { departmentId },
        });
        const people = await transaction.employee.updateMany({
          where: { positionId: id },
          data: { departmentId },
        });
        // Planned moves into or out of this position still to take effect
        // would otherwise no longer match and be refused on their day.
        const into = await transaction.employeeJobChange.updateMany({
          where: { toPositionId: id, status: { in: ["PROPOSED", "APPROVED"] } },
          data: { toDepartmentId: departmentId },
        });
        const outOf = await transaction.employeeJobChange.updateMany({
          where: { fromPositionId: id, status: { in: ["PROPOSED", "APPROVED"] } },
          data: { fromDepartmentId: departmentId },
        });
        moved = {
          assignments: assignments.count,
          people: people.count,
          plannedChanges: into.count + outOf.count,
        };
      }

      const updated = await transaction.position.findUniqueOrThrow({
        where: {
          id,
        },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "Position",
        entityId: updated.id,
        description: moving
          ? `Moved position ${updated.title} from ${current.department.name} to ${targetDepartment?.name}.`
          : `Updated position ${updated.title}.`,
        oldValues: {
          departmentId: current.departmentId,
          departmentName: current.department.name,
          title: current.title,
          authority: current.authority,
          code: current.code,
          description: current.description,
          systemRoleCode: current.systemRoleCode,
          isActive: current.isActive,
        },
        newValues: {
          departmentId: updated.departmentId,
          ...(moving
            ? {
                departmentName: targetDepartment?.name,
                movedAssignments: moved.assignments,
                movedPeople: moved.people,
                movedPlannedChanges: moved.plannedChanges,
              }
            : {}),
          title: updated.title,
          authority: updated.authority,
          code: updated.code,
          description: updated.description,
          systemRoleCode: updated.systemRoleCode,
          isActive: updated.isActive,
        },
        ...metadata,
      });

      return moved;
    });

    if (!result) {
      return {
        status: "conflict",
        message:
          "This position changed while it was being saved. Refresh the page.",
      };
    }

    const holders = await prisma.employee.findMany({
      where: {
        positionId: id,
        user: {
          isNot: null,
        },
      },
      select: {
        id: true,
        user: {
          select: {
            id: true,
          },
        },
      },
    });

    for (const holder of holders) {
      if (holder.user) {
        await syncEmployeeAccessRoles(holder.user.id, holder.id);
      }
    }

    await recheckAfterStructureChange(await getSessionOrganizationId());
    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath(`/people/structure/positions/${id}`);
    revalidatePath(`/people/structure/positions/${id}/edit`);
    if (moving) {
      revalidatePath(`/people/structure/departments/${current.departmentId}`);
      revalidatePath(`/people/structure/departments/${departmentId}`);
      revalidatePath("/people/employees", "layout");
    }

    return {
      status: "success",
      message: moving
        ? `Position moved to ${targetDepartment?.name}.${result.people > 0 ? ` ${result.people === 1 ? "The person" : `The ${result.people} people`} in it moved with it.` : ""}`
        : "Position updated successfully.",
    };
  } catch (error: unknown) {
    console.error("Unable to update position:", error);

    return {
      status: "error",
      message: "The position could not be updated.",
    };
  }
}
