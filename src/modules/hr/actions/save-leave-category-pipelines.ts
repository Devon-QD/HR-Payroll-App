"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  getLeaveCategoryPipelines,
  saveLeaveCategoryPipelines as persistLeaveCategoryPipelines,
} from "@/src/modules/hr/data/leave-category-pipeline-server";
import {
  cloneLeaveCategoryPipelines,
  parseLeaveCategoryPipelines,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";
import { prisma } from "@/lib/prisma";

export type LeaveCategoryPipelinesFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parsePipelinesPayload(
  raw: string,
): LeaveCategoryPipelines | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    return parseLeaveCategoryPipelines(parsed);
  } catch {
    return null;
  }
}

export async function saveLeaveCategoryPipelinesAction(
  _previousState: LeaveCategoryPipelinesFormState,
  formData: FormData,
): Promise<LeaveCategoryPipelinesFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  let user;

  try {
    user = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "An active user account is required.",
    };
  }

  const organizationId =
    user.employee?.organizationId ?? user.organizationId;

  const pipelines = parsePipelinesPayload(
    textValue(formData, "categoryPipelinesJson"),
  );

  if (!pipelines) {
    return {
      status: "error",
      message: "Category pipeline configuration is missing or invalid.",
    };
  }

  const previous = await getLeaveCategoryPipelines(organizationId);
  const next = cloneLeaveCategoryPipelines(pipelines);

  const result = await persistLeaveCategoryPipelines({
    organizationId,
    pipelines: next,
  });

  if (!result.ok) {
    return {
      status: "error",
      message: result.errors[0] ?? result.message,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.auditEvent.create({
      data: {
        userId: user.id,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "DomainSetting",
        entityId: "leave.workflow.categoryPipelines",
        description: "Updated leave category pipelines.",
        oldValues: { categoryPipelines: previous },
        newValues: { categoryPipelines: next },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("Unable to audit leave category pipeline save:", error);
  }

  revalidatePath("/people/leave/workflow");
  revalidatePath("/people/leave/types");
  revalidatePath("/administration/settings");
  revalidatePath("/people/leave");

  return {
    status: "success",
    message: "Category pipelines saved.",
  };
}
