import { prisma } from "@/lib/prisma";
import {
  getPipelineForCategory,
  resolveLeaveCategoryPipelineKey,
  snapshotLeaveCategoryPipeline,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  DEFAULT_LEAVE_WORKFLOW_SETTINGS,
  LEAVE_WORKFLOW_SETTING_CODE,
  parseLeaveWorkflowSettings,
} from "@/src/modules/hr/lib/leave-workflow-settings";
import { defaultLeaveCategoryPipelines } from "@/src/modules/hr/lib/leave-category-pipeline";

async function loadParsedLeaveWorkflow(organizationId: string) {
  const setting = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_WORKFLOW_SETTING_CODE,
      },
    },
    select: {
      value: true,
      status: true,
      version: true,
    },
  });

  if (!setting || setting.status !== "ACTIVE") {
    return {
      settings: {
        ...DEFAULT_LEAVE_WORKFLOW_SETTINGS,
        categoryPipelines: defaultLeaveCategoryPipelines(),
        categoryPipelinesSource: "default" as const,
      },
      version: 0,
      rawValue: null as unknown,
    };
  }

  return {
    settings: parseLeaveWorkflowSettings(setting.value),
    version: setting.version,
    rawValue: setting.value,
  };
}

/** All category pipelines for an org (defaults / migrated / stored). */
export async function getLeaveCategoryPipelines(
  organizationId: string,
): Promise<LeaveCategoryPipelines> {
  const { settings } = await loadParsedLeaveWorkflow(organizationId);
  return settings.categoryPipelines;
}

/** Single category pipeline (PERSONAL/OTHER/SICK/VACATION). */
export async function getLeaveCategoryPipeline(
  organizationId: string,
  category: LeaveCategoryPipelineKey | string | null | undefined,
): Promise<LeaveCategoryPipeline> {
  const pipelines = await getLeaveCategoryPipelines(organizationId);
  return getPipelineForCategory(pipelines, category);
}

/**
 * Snapshot the org pipeline for a leave type’s category at submit time.
 * Runtime should persist the returned JSON on the request.
 */
export async function snapshotLeaveCategoryPipelineForOrg(input: {
  organizationId: string;
  category: LeaveCategoryPipelineKey | string | null | undefined;
  capturedAt?: string;
}): Promise<LeaveCategoryPipelineSnapshot> {
  const pipeline = await getLeaveCategoryPipeline(
    input.organizationId,
    input.category,
  );

  return snapshotLeaveCategoryPipeline({
    category: resolveLeaveCategoryPipelineKey(input.category),
    pipeline,
    capturedAt: input.capturedAt,
  });
}

export type LeaveCategoryPipelinesLoad = {
  pipelines: LeaveCategoryPipelines;
  source: "stored" | "migrated" | "default";
  /** DomainSetting version (0 when no row). */
  version: number;
  /** True when JSON lacked categoryPipelines and parse migrated from legacy mode. */
  needsBackfill: boolean;
};

export async function loadLeaveCategoryPipelines(
  organizationId: string,
): Promise<LeaveCategoryPipelinesLoad> {
  const { settings, version } = await loadParsedLeaveWorkflow(organizationId);

  return {
    pipelines: settings.categoryPipelines,
    source: settings.categoryPipelinesSource,
    version,
    needsBackfill: settings.categoryPipelinesSource === "migrated",
  };
}
