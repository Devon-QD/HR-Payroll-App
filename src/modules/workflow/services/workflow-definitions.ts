import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getLeaveCategoryPipelines } from "@/src/modules/hr/data/get-leave-category-pipeline";
import { parseLeaveWorkflowProfilePipelines } from "@/src/modules/hr/lib/leave-workflow-profile";
import type { WorkflowDefinitionSpec } from "@/src/modules/workflow/lib/engine-types";
import {
  definitionCanonicalContent,
  LEAVE_ORG_SOURCE_KEY,
  LEAVE_SOURCE_ORG,
  LEAVE_SOURCE_PROFILE,
  LEAVE_WORKFLOW_KEY,
  leaveDefinitionSpecsForPipelines,
} from "@/src/modules/workflow/leave/leave-definitions";

export function definitionContentHash(spec: WorkflowDefinitionSpec): string {
  return createHash("sha256").update(definitionCanonicalContent(spec)).digest("hex").slice(0, 32);
}

/**
 * Find or INSERT the definition for a spec. Never updates an existing row:
 * definitions are content-addressed, so a changed source yields a new row.
 */
export async function ensureWorkflowDefinition(input: {
  organizationId: string;
  spec: WorkflowDefinitionSpec;
  createdByUserId?: string | null;
}): Promise<{ id: string; created: boolean }> {
  const contentHash = definitionContentHash(input.spec);
  const key = {
    organizationId: input.organizationId,
    workflowKey: input.spec.workflowKey,
    sourceType: input.spec.sourceType,
    sourceKey: input.spec.sourceKey,
    category: input.spec.category,
    contentHash,
  };
  const existing = await prisma.workflowDefinition.findUnique({
    where: {
      organizationId_workflowKey_sourceType_sourceKey_category_contentHash: key,
    },
    select: { id: true },
  });
  if (existing) return { id: existing.id, created: false };

  try {
    const created = await prisma.workflowDefinition.create({
      data: {
        ...key,
        name: input.spec.name,
        kind: input.spec.kind,
        createdByUserId: input.createdByUserId ?? null,
        steps: {
          create: input.spec.steps.map((step) => ({
            sequence: step.sequence,
            action: step.action,
            assigneeRule: step.assigneeRule,
            positionId: step.positionId,
            capabilityCode: step.capabilityCode,
            label: step.label,
            reminderAfterHours: step.reminderAfterHours ?? null,
            escalateAfterHours: step.escalateAfterHours ?? null,
          })),
        },
      },
      select: { id: true },
    });
    return { id: created.id, created: true };
  } catch (error) {
    // Concurrent insert of the same content: use the winner.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await prisma.workflowDefinition.findUniqueOrThrow({
        where: {
          organizationId_workflowKey_sourceType_sourceKey_category_contentHash: key,
        },
        select: { id: true },
      });
      return { id: winner.id, created: false };
    }
    throw error;
  }
}

/**
 * Additive conversion of every leave policy source into engine definitions:
 * the org `leave.workflow` category pipelines and each LeaveWorkflowProfile
 * (active or not — history may reference inactive ones). Source rows are
 * read only.
 */
export async function syncLeaveWorkflowDefinitions(input: {
  organizationId: string;
  createdByUserId?: string | null;
}): Promise<{ total: number; created: number }> {
  const [orgPipelines, profiles] = await Promise.all([
    getLeaveCategoryPipelines(input.organizationId),
    prisma.leaveWorkflowProfile.findMany({
      where: { organizationId: input.organizationId },
      select: { id: true, name: true, categoryPipelines: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const specs = [
    ...leaveDefinitionSpecsForPipelines({
      sourceType: LEAVE_SOURCE_ORG,
      sourceKey: LEAVE_ORG_SOURCE_KEY,
      sourceName: "Organisation default",
      pipelines: orgPipelines,
    }),
    ...profiles.flatMap((profile) =>
      leaveDefinitionSpecsForPipelines({
        sourceType: LEAVE_SOURCE_PROFILE,
        sourceKey: profile.id,
        sourceName: profile.name,
        pipelines: parseLeaveWorkflowProfilePipelines(profile.categoryPipelines),
      }),
    ),
  ];

  let created = 0;
  for (const spec of specs) {
    const result = await ensureWorkflowDefinition({
      organizationId: input.organizationId,
      spec,
      createdByUserId: input.createdByUserId,
    });
    if (result.created) created += 1;
  }
  return { total: specs.length, created };
}

export { LEAVE_WORKFLOW_KEY };
