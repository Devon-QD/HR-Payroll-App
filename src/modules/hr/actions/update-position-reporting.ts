"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";

export type PositionReportingFormState = {
  status: "idle" | "success" | "error" | "conflict";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function wouldCreateCircularHierarchy(
  db: Prisma.TransactionClient,
  positionId: string,
  proposedManagerId: string,
): Promise<boolean> {
  if (positionId === proposedManagerId) {
    return true;
  }

  const visited = new Set<string>();
  let currentId: string | null = proposedManagerId;

  while (currentId) {
    if (currentId === positionId) {
      return true;
    }

    if (visited.has(currentId)) {
      return true;
    }

    visited.add(currentId);

    const current: {
      reportsToPositionId: string | null;
    } | null = await db.position.findUnique({
      where: {
        id: currentId,
      },
      select: {
        reportsToPositionId: true,
      },
    });

    currentId = current?.reportsToPositionId ?? null;
  }

  return false;
}

export async function updatePositionReporting(
  _previousState: PositionReportingFormState,
  formData: FormData,
): Promise<PositionReportingFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const positionId = textValue(formData, "positionId");

  const submittedUpdatedAt = textValue(formData, "updatedAt");

  const managerValue = textValue(formData, "reportsToPositionId");

  const returnTo = textValue(formData, "returnTo");

  const reportsToPositionId = managerValue.length > 0 ? managerValue : null;

  if (!positionId || !submittedUpdatedAt) {
    return {
      status: "error",
      message: "The position reporting information is incomplete.",
    };
  }

  const position = await prisma.position.findUnique({
    where: {
      id: positionId,
    },
    include: {
      department: {
        select: {
          organizationId: true,
        },
      },
      reportsToPosition: {
        select: {
          id: true,
          title: true,
        },
      },
    },
  });

  if (!position) {
    return {
      status: "error",
      message: "The position no longer exists.",
    };
  }

  if (position.updatedAt.toISOString() !== submittedUpdatedAt) {
    return {
      status: "conflict",
      message: "Someone else changed this position while you were working. Refresh the page, then try again.",
    };
  }

  let managerTitle: string | null = null;

  if (reportsToPositionId) {
    const proposedManager = await prisma.position.findUnique({
      where: {
        id: reportsToPositionId,
      },
      include: {
        department: {
          select: {
            organizationId: true,
          },
        },
      },
    });

    if (
      !proposedManager ||
      proposedManager.department.organizationId !==
        position.department.organizationId
    ) {
      return {
        status: "error",
        message: "We couldn't use the reporting position you chose. Refresh the page and choose again.",
      };
    }

    managerTitle = proposedManager.title;
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const saved = await prisma.$transaction(async (transaction) => {
      // One structure change at a time, so two together can't make a circle.
      const { organizationId } = position.department;
      await lockAdvisoryXact(transaction, "governance", organizationId);
      if ((await getGovernancePolicy(organizationId, transaction)).approveReportingChanges) return "NEEDS_APPROVAL" as const;
      if (reportsToPositionId && (await wouldCreateCircularHierarchy(transaction, positionId, reportsToPositionId))) return "CIRCLE" as const;

      const updateResult = await transaction.position.updateMany({
        where: {
          id: positionId,
          updatedAt: position.updatedAt,
        },
        data: {
          reportsToPositionId,
        },
      });

      if (updateResult.count !== 1) {
        return false;
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "PositionReporting",
          entityId: positionId,
          description: `Updated reporting relationship for ${position.title}.`,
          oldValues: {
            reportsToPositionId: position.reportsToPositionId,
            reportsToPositionTitle: position.reportsToPosition?.title ?? null,
          },
          newValues: {
            reportsToPositionId,
            reportsToPositionTitle: managerTitle,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return true;
    });

    if (saved === "NEEDS_APPROVAL") {
      return {
        status: "error",
        message: "Someone else has to approve changes to reporting lines here. Add this one to a draft, then send it for approval.",
      };
    }

    if (saved === "CIRCLE") {
      return {
        status: "error",
        message:
          "This reporting relationship would create a circular organizational structure.",
      };
    }

    if (!saved) {
      return {
        status: "conflict",
        message: "The position changed while being saved.",
      };
    }

    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath(`/people/structure/positions/${positionId}`);
    revalidatePath(`/people/structure/positions/${positionId}/reporting`);

    if (returnTo) {
      redirect(returnTo);
    }

    return {
      status: "success",
      message: "Reporting relationship updated successfully.",
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    console.error("Unable to update position reporting:", error);

    return {
      status: "error",
      message: "The reporting relationship could not be updated.",
    };
  }
}
