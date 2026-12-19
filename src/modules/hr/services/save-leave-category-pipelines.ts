import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  cloneLeaveCategoryPipelines,
  validateLeaveCategoryPipelines,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  DEFAULT_LEAVE_WORKFLOW_SETTINGS,
  LEAVE_WORKFLOW_SETTING_CODE,
  parseLeaveWorkflowSettings,
  toLeaveWorkflowSettingValue,
  type LeaveWorkflowSettings,
} from "@/src/modules/hr/lib/leave-workflow-settings";

export type SaveLeaveCategoryPipelinesResult =
  | {
      ok: true;
      settings: LeaveWorkflowSettings;
      version: number;
      created: boolean;
    }
  | {
      ok: false;
      message: string;
      errors: string[];
    };

/**
 * Persist per-category pipelines on DomainSetting `leave.workflow`, preserving
 * legacy mode fields so existing runtime keeps working.
 */
export async function saveLeaveCategoryPipelines(input: {
  organizationId: string;
  pipelines: LeaveCategoryPipelines;
}): Promise<SaveLeaveCategoryPipelinesResult> {
  const pipelines = cloneLeaveCategoryPipelines(input.pipelines);
  const errors = validateLeaveCategoryPipelines(pipelines);

  if (errors.length > 0) {
    return {
      ok: false,
      message: "The leave approval steps couldn't be read. Refresh the page and try again.",
      errors,
    };
  }

  const existing = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId: input.organizationId,
        settingCode: LEAVE_WORKFLOW_SETTING_CODE,
      },
    },
    select: {
      id: true,
      value: true,
      version: true,
    },
  });

  const current = existing
    ? parseLeaveWorkflowSettings(existing.value)
    : { ...DEFAULT_LEAVE_WORKFLOW_SETTINGS };

  const nextSettings: LeaveWorkflowSettings = {
    ...current,
    categoryPipelines: pipelines,
    categoryPipelinesSource: "stored",
  };
  const nextValue = toLeaveWorkflowSettingValue(nextSettings);

  if (existing) {
    const updated = await prisma.domainSetting.update({
      where: { id: existing.id },
      data: {
        value: nextValue,
        version: existing.version + 1,
        status: ConfigurationStatus.ACTIVE,
        name: "Leave approval workflow",
        description:
          "Controls leave acknowledgement and approval. Includes per-category pipelines (Sick / Vacation / Personal / Other) plus legacy mode fields.",
        dataType: SettingDataType.JSON,
        moduleKey: "leave",
      },
      select: { version: true },
    });

    return {
      ok: true,
      settings: nextSettings,
      version: updated.version,
      created: false,
    };
  }

  const created = await prisma.domainSetting.create({
    data: {
      organizationId: input.organizationId,
      settingCode: LEAVE_WORKFLOW_SETTING_CODE,
      moduleKey: "leave",
      name: "Leave approval workflow",
      description:
        "Controls leave acknowledgement and approval. Includes per-category pipelines (Sick / Vacation / Personal / Other) plus legacy mode fields.",
      dataType: SettingDataType.JSON,
      value: nextValue,
      status: ConfigurationStatus.ACTIVE,
    },
    select: { version: true },
  });

  return {
    ok: true,
    settings: nextSettings,
    version: created.version,
    created: true,
  };
}

/**
 * Write migrated/default categoryPipelines back to DomainSetting when the org
 * still only has legacy single-mode JSON. No-op when already stored.
 */
export async function backfillLeaveCategoryPipelinesIfNeeded(
  organizationId: string,
): Promise<{
  backfilled: boolean;
  settings: LeaveWorkflowSettings;
  version: number;
}> {
  const existing = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_WORKFLOW_SETTING_CODE,
      },
    },
    select: {
      id: true,
      value: true,
      version: true,
      status: true,
    },
  });

  if (!existing || existing.status !== "ACTIVE") {
    const defaults = { ...DEFAULT_LEAVE_WORKFLOW_SETTINGS };
    const created = await saveLeaveCategoryPipelines({
      organizationId,
      pipelines: defaults.categoryPipelines,
    });

    if (!created.ok) {
      return {
        backfilled: false,
        settings: defaults,
        version: 0,
      };
    }

    return {
      backfilled: true,
      settings: created.settings,
      version: created.version,
    };
  }

  const parsed = parseLeaveWorkflowSettings(existing.value);

  if (parsed.categoryPipelinesSource === "stored") {
    return {
      backfilled: false,
      settings: parsed,
      version: existing.version,
    };
  }

  const saved = await saveLeaveCategoryPipelines({
    organizationId,
    pipelines: parsed.categoryPipelines,
  });

  if (!saved.ok) {
    return {
      backfilled: false,
      settings: parsed,
      version: existing.version,
    };
  }

  return {
    backfilled: true,
    settings: saved.settings,
    version: saved.version,
  };
}
