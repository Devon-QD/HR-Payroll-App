"use server";

import { jobDescriptionInOrg, positionInOrg } from "@/src/modules/auth/lib/tenant-scope";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  JobCriterionType,
  JobDescriptionStatus,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { applyJobDescriptionOrgPlacement } from "@/src/modules/hr/lib/apply-job-description-org-placement";
import { parseJobDescriptionDocumentCriteria } from "@/src/modules/hr/lib/job-description-form-sections";
import {
  JobDescriptionOrgPlacementError,
  type JobDescriptionOrgNarrativeSnapshot,
  type JobDescriptionOrgPlacementInput,
} from "@/src/modules/hr/lib/job-description-org-placement";

export type JobDescriptionFormState = {
  status: "idle" | "error" | "conflict";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function nullableId(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseOrgPlacementFromForm(
  formData: FormData,
  positionId: string,
): JobDescriptionOrgPlacementInput {
  return {
    positionId,
    departmentId: textValue(formData, "departmentId"),
    subDepartmentId: nullableId(formData, "subDepartmentId"),
    reportsToPositionId: nullableId(formData, "reportsToPositionId"),
    headOfDepartmentPositionId: nullableId(
      formData,
      "headOfDepartmentPositionId",
    ),
    supervisedPositionIds: formData
      .getAll("supervisedPositionIds")
      .filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      ),
  };
}

function narrativeFromForm(
  formData: FormData,
  orgSnapshot: JobDescriptionOrgNarrativeSnapshot,
) {
  const summary = nullableText(formData, "summary");

  return {
    summary,
    positionPurpose: summary,
    reportsTo: orgSnapshot.reportsTo,
    supervisoryResponsibility: orgSnapshot.supervisoryResponsibility,
    subDepartment: orgSnapshot.subDepartment,
    headOfDepartment: orgSnapshot.headOfDepartment,
    qualifications: nullableText(formData, "qualifications"),
    requiredExperience: nullableText(formData, "requiredExperience"),
    workingConditions: nullableText(formData, "workingConditions"),
    decisionMakingAuthority: nullableText(
      formData,
      "decisionMakingAuthority",
    ),
    knowledgeSkillsAbilities: nullableText(
      formData,
      "knowledgeSkillsAbilities",
    ),
    confidentiality: nullableText(formData, "confidentiality"),
    revisionsNote: nullableText(formData, "revisionsNote"),
  };
}

function revalidateJobDescriptionPaths(
  positionId: string,
  jobDescriptionId: string,
) {
  revalidatePath(
    `/people/structure/positions/${positionId}/job-descriptions/${jobDescriptionId}`,
  );
  revalidatePath(`/people/structure/positions/${positionId}/job-descriptions`);
  revalidatePath(`/people/structure/positions/${positionId}`);
  revalidatePath(`/people/structure/positions/${positionId}/reporting`);
  revalidatePath("/people/structure");
  revalidatePath("/people/structure/chart");
  revalidatePath("/administration/organization");
  revalidatePath("/administration/organization/reporting");
  revalidatePath("/me/job-description");
  revalidatePath("/people/employees");
}

function jobDescriptionSaveError(
  error: unknown,
): JobDescriptionFormState {
  if (
    error instanceof JobDescriptionOrgPlacementError &&
    error.message === "POSITION_CONFLICT"
  ) {
    return {
      status: "conflict",
      message: "The organisation changed elsewhere. Refresh before saving.",
    };
  }

  if (error instanceof JobDescriptionOrgPlacementError) {
    return {
      status: "error",
      message: error.message,
    };
  }

  console.error("Unable to save job description:", error);

  return {
    status: "error",
    message: "The job description could not be saved.",
  };
}

function documentCriteriaFromForm(formData: FormData) {
  return parseJobDescriptionDocumentCriteria(formData).map((criterion) => ({
    criterionType: criterion.criterionType as JobCriterionType,
    title: criterion.title,
    description: criterion.description,
    measurement: criterion.measurement,
    weight: new Prisma.Decimal(criterion.weight),
    sortOrder: criterion.sortOrder,
    isActive: criterion.isActive,
  }));
}

export async function createJobDescription(
  _previousState: JobDescriptionFormState,
  formData: FormData,
): Promise<JobDescriptionFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const positionId = textValue(formData, "positionId");
  const title = textValue(formData, "title");
  const effectiveFrom = parseDate(textValue(formData, "effectiveFrom"));
  const effectiveUntil = parseDate(textValue(formData, "effectiveUntil"));

  const positionUpdatedAt = textValue(formData, "positionUpdatedAt");

  if (!positionId || title.length < 2 || !effectiveFrom || !positionUpdatedAt) {
    return {
      status: "error",
      message: "Position, title and effective-from date are required.",
    };
  }

  if (effectiveUntil && effectiveUntil < effectiveFrom) {
    return {
      status: "error",
      message: "Effective-until date cannot be before effective-from date.",
    };
  }

  try {
    const criteria = documentCriteriaFromForm(formData);
    const metadata = await getAuditRequestMetadata(formData);
    const placement = parseOrgPlacementFromForm(formData, positionId);
    const created = await prisma.$transaction(async (transaction) => {
      const orgSnapshot = await applyJobDescriptionOrgPlacement(transaction, {
        actorUserId: actor.actor.userId,
        metadata,
        placement,
        submittedPositionUpdatedAt: positionUpdatedAt,
      });

      const position = await transaction.position.findUnique({
        where: {
          id: positionId,
          ...positionInOrg(await requireSessionOrganizationId()),
        },
        select: {
          id: true,
          title: true,
        },
      });

      if (!position) {
        throw new JobDescriptionOrgPlacementError(
          "The position no longer exists.",
        );
      }

      const latest = await transaction.positionJobDescription.findFirst({
        where: {
          positionId,
        },
        orderBy: {
          versionNumber: "desc",
        },
        select: {
          versionNumber: true,
        },
      });

      const currentVersion =
        await transaction.positionJobDescription.findFirst({
          where: {
            positionId,
            isCurrent: true,
          },
          select: {
            id: true,
          },
        });

      const makeLive = !currentVersion;
      const versionNumber = (latest?.versionNumber ?? 0) + 1;
      const status = makeLive
        ? JobDescriptionStatus.ACTIVE
        : JobDescriptionStatus.DRAFT;

      const jobDescription = await transaction.positionJobDescription.create({
        data: {
          positionId,
          versionNumber,
          title,
          ...narrativeFromForm(formData, orgSnapshot),
          status,
          effectiveFrom,
          effectiveUntil,
          isCurrent: makeLive,
          criteria: {
            create: criteria,
          },
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "CREATE",
          entityType: "PositionJobDescription",
          entityId: jobDescription.id,
          description: `Created job description version ${versionNumber} for ${position.title}.`,
          newValues: {
            positionId,
            versionNumber,
            title,
            effectiveFrom,
            effectiveUntil,
            criterionCount: criteria.length,
            status,
            isCurrent: makeLive,
            ...orgSnapshot,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return jobDescription;
    });

    revalidateJobDescriptionPaths(positionId, created.id);

    redirect(
      `/people/structure/positions/${positionId}/job-descriptions/${created.id}`,
    );
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    return jobDescriptionSaveError(error);
  }
}

export async function updateJobDescription(
  _previousState: JobDescriptionFormState,
  formData: FormData,
): Promise<JobDescriptionFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const id = textValue(formData, "id");
  const positionId = textValue(formData, "positionId");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const positionUpdatedAt = textValue(formData, "positionUpdatedAt");
  const title = textValue(formData, "title");
  const effectiveFrom = parseDate(textValue(formData, "effectiveFrom"));
  const effectiveUntil = parseDate(textValue(formData, "effectiveUntil"));

  if (!id || !positionId || !submittedUpdatedAt || !positionUpdatedAt) {
    return {
      status: "error",
      message: "The job-description information is incomplete.",
    };
  }

  if (effectiveUntil && effectiveFrom && effectiveUntil < effectiveFrom) {
    return {
      status: "error",
      message: "Effective-until date cannot be before effective-from date.",
    };
  }

  try {
    const current = await prisma.positionJobDescription.findUnique({
      where: {
        id,
        ...jobDescriptionInOrg(await requireSessionOrganizationId()),
      },
      include: {
        criteria: true,
      },
    });

    if (!current || current.positionId !== positionId) {
      return {
        status: "error",
        message: "The job description no longer exists.",
      };
    }

    if (current.updatedAt.toISOString() !== submittedUpdatedAt) {
      return {
        status: "conflict",
        message:
          "This job description changed elsewhere. Refresh before saving.",
      };
    }

    const retired = current.status === JobDescriptionStatus.RETIRED;
    const canEditContent = !retired;

    if (canEditContent && (title.length < 2 || !effectiveFrom)) {
      return {
        status: "error",
        message: "The job-description information is incomplete.",
      };
    }

    const criteria = canEditContent ? documentCriteriaFromForm(formData) : null;
    const metadata = await getAuditRequestMetadata(formData);
    const placement = parseOrgPlacementFromForm(formData, positionId);
    const saved = await prisma.$transaction(async (transaction) => {
      const orgSnapshot = await applyJobDescriptionOrgPlacement(transaction, {
        actorUserId: actor.actor.userId,
        metadata,
        placement,
        submittedPositionUpdatedAt: positionUpdatedAt,
      });

      const contentData = canEditContent
        ? {
            title,
            ...narrativeFromForm(formData, orgSnapshot),
            effectiveFrom: effectiveFrom ?? current.effectiveFrom,
            effectiveUntil,
          }
        : orgSnapshot;

      const updatedCount = await transaction.positionJobDescription.updateMany({
        where: {
          id,
          updatedAt: current.updatedAt,
        },
        data: contentData,
      });

      if (updatedCount.count !== 1) {
        return false;
      }

      if (canEditContent && criteria) {
        await transaction.jobDescriptionCriterion.deleteMany({
          where: {
            jobDescriptionId: id,
          },
        });

        if (criteria.length > 0) {
          await transaction.jobDescriptionCriterion.createMany({
            data: criteria.map((criterion) => ({
              jobDescriptionId: id,
              ...criterion,
            })),
          });
        }
      }

      const updated =
        await transaction.positionJobDescription.findUniqueOrThrow({
          where: {
            id,
          },
        });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "PositionJobDescription",
          entityId: id,
          description: `Updated job description version ${updated.versionNumber}.`,
          oldValues: {
            title: current.title,
            summary: current.summary,
            positionPurpose: current.positionPurpose,
            reportsTo: current.reportsTo,
            supervisoryResponsibility: current.supervisoryResponsibility,
            subDepartment: current.subDepartment,
            headOfDepartment: current.headOfDepartment,
            qualifications: current.qualifications,
            requiredExperience: current.requiredExperience,
            workingConditions: current.workingConditions,
            decisionMakingAuthority: current.decisionMakingAuthority,
            knowledgeSkillsAbilities: current.knowledgeSkillsAbilities,
            confidentiality: current.confidentiality,
            revisionsNote: current.revisionsNote,
            effectiveFrom: current.effectiveFrom,
            effectiveUntil: current.effectiveUntil,
            criterionCount: current.criteria.length,
          },
          newValues: {
            title: updated.title,
            summary: updated.summary,
            positionPurpose: updated.positionPurpose,
            reportsTo: updated.reportsTo,
            supervisoryResponsibility: updated.supervisoryResponsibility,
            subDepartment: updated.subDepartment,
            headOfDepartment: updated.headOfDepartment,
            qualifications: updated.qualifications,
            requiredExperience: updated.requiredExperience,
            workingConditions: updated.workingConditions,
            decisionMakingAuthority: updated.decisionMakingAuthority,
            knowledgeSkillsAbilities: updated.knowledgeSkillsAbilities,
            confidentiality: updated.confidentiality,
            revisionsNote: updated.revisionsNote,
            effectiveFrom: updated.effectiveFrom,
            effectiveUntil: updated.effectiveUntil,
            criterionCount: canEditContent
              ? (criteria?.length ?? 0)
              : current.criteria.length,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return true;
    });

    if (!saved) {
      return {
        status: "conflict",
        message:
          "This job description changed during saving. Refresh the page.",
      };
    }

    revalidateJobDescriptionPaths(positionId, id);

    redirect(
      `/people/structure/positions/${positionId}/job-descriptions/${id}`,
    );
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    return jobDescriptionSaveError(error);
  }
}

export async function activateJobDescription(
  formData: FormData,
): Promise<void> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    throw new Error(actor.message);
  }

  const id = textValue(formData, "id");
  const positionId = textValue(formData, "positionId");

  if (!id || !positionId) {
    return;
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (transaction) => {
    const current = await transaction.positionJobDescription.findUnique({
      where: {
        id,
      },
    });

    if (!current || current.positionId !== positionId) {
      return;
    }

    await transaction.positionJobDescription.updateMany({
      where: {
        positionId,
        id: {
          not: id,
        },
        isCurrent: true,
      },
      data: {
        isCurrent: false,
        status: JobDescriptionStatus.RETIRED,
      },
    });

    await transaction.positionJobDescription.update({
      where: {
        id,
      },
      data: {
        isCurrent: true,
        status: JobDescriptionStatus.ACTIVE,
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "ACTIVATE",
        entityType: "PositionJobDescription",
        entityId: id,
        description: `Activated job description version ${current.versionNumber}.`,
        oldValues: {
          status: current.status,
          isCurrent: current.isCurrent,
        },
        newValues: {
          status: JobDescriptionStatus.ACTIVE,
          isCurrent: true,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidateJobDescriptionPaths(positionId, id);
}

export async function cloneJobDescription(formData: FormData): Promise<void> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    throw new Error(actor.message);
  }

  const id = textValue(formData, "id");
  const positionId = textValue(formData, "positionId");

  if (!id || !positionId) {
    return;
  }

  const metadata = await getAuditRequestMetadata(formData);
  const cloned = await prisma.$transaction(async (transaction) => {
    const source = await transaction.positionJobDescription.findFirst({
      where: {
        id,
        positionId,
      },
      include: {
        position: {
          select: {
            title: true,
          },
        },
        criteria: {
          orderBy: [
            {
              sortOrder: "asc",
            },
            {
              createdAt: "asc",
            },
          ],
        },
      },
    });

    if (!source) {
      return null;
    }

    const latest = await transaction.positionJobDescription.findFirst({
      where: {
        positionId,
      },
      orderBy: {
        versionNumber: "desc",
      },
      select: {
        versionNumber: true,
      },
    });

    const versionNumber = (latest?.versionNumber ?? 0) + 1;

    const created = await transaction.positionJobDescription.create({
      data: {
        positionId,
        versionNumber,
        title: source.title,
        summary: source.summary,
        positionPurpose: source.positionPurpose,
        reportsTo: source.reportsTo,
        supervisoryResponsibility: source.supervisoryResponsibility,
        subDepartment: source.subDepartment,
        headOfDepartment: source.headOfDepartment,
        qualifications: source.qualifications,
        requiredExperience: source.requiredExperience,
        workingConditions: source.workingConditions,
        decisionMakingAuthority: source.decisionMakingAuthority,
        knowledgeSkillsAbilities: source.knowledgeSkillsAbilities,
        confidentiality: source.confidentiality,
        revisionsNote: source.revisionsNote,
        status: JobDescriptionStatus.DRAFT,
        effectiveFrom: new Date(),
        effectiveUntil: null,
        isCurrent: false,
        criteria: {
          create: source.criteria.map((criterion) => ({
            criterionType: criterion.criterionType,
            title: criterion.title,
            description: criterion.description,
            measurement: criterion.measurement,
            weight: criterion.weight,
            sortOrder: criterion.sortOrder,
            isActive: criterion.isActive,
          })),
        },
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CLONE",
        entityType: "PositionJobDescription",
        entityId: created.id,
        description: `Created job description version ${versionNumber} from version ${source.versionNumber} for ${source.position.title}.`,
        oldValues: {
          sourceId: source.id,
          sourceVersion: source.versionNumber,
        },
        newValues: {
          id: created.id,
          versionNumber,
          status: JobDescriptionStatus.DRAFT,
          criterionCount: source.criteria.length,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    return created;
  });

  if (!cloned) {
    return;
  }

  revalidatePath(`/people/structure/positions/${positionId}/job-descriptions`);
  revalidatePath("/me/job-description");
  revalidatePath("/people/employees");

  redirect(
    `/people/structure/positions/${positionId}/job-descriptions/${cloned.id}`,
  );
}

export async function retireJobDescription(formData: FormData): Promise<void> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    throw new Error(actor.message);
  }

  const id = textValue(formData, "id");
  const positionId = textValue(formData, "positionId");

  if (!id || !positionId) {
    return;
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (transaction) => {
    const current = await transaction.positionJobDescription.findFirst({
      where: {
        id,
        positionId,
      },
    });

    if (!current) {
      return;
    }

    const updated = await transaction.positionJobDescription.update({
      where: {
        id,
      },
      data: {
        status: JobDescriptionStatus.RETIRED,
        isCurrent: false,
        effectiveUntil: current.effectiveUntil ?? new Date(),
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "RETIRE",
        entityType: "PositionJobDescription",
        entityId: id,
        description: `Retired job description version ${updated.versionNumber}.`,
        oldValues: {
          status: current.status,
          isCurrent: current.isCurrent,
          effectiveUntil: current.effectiveUntil,
        },
        newValues: {
          status: updated.status,
          isCurrent: updated.isCurrent,
          effectiveUntil: updated.effectiveUntil,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidatePath(`/people/structure/positions/${positionId}/job-descriptions`);
  revalidatePath("/me/job-description");
  revalidatePath("/people/employees");
}
