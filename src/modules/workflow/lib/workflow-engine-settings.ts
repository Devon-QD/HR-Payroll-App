/**
 * Engine switches (DomainSetting `workflow.engine`). Client-safe.
 *
 * Defaults keep today's behaviour: leave routing stays legacy-authoritative
 * with the engine in shadow, and reminders / escalation are off.
 */

export const WORKFLOW_ENGINE_SETTING_CODE = "workflow.engine";

export const WORKFLOW_LEAVE_MODES = ["SHADOW", "AUTHORITATIVE", "GOVERNANCE"] as const;
export type WorkflowLeaveMode = (typeof WORKFLOW_LEAVE_MODES)[number];

/** Where new appraisals run. */
export type AppraisalMode = "EARLIER" | "GOVERNANCE";

export type WorkflowEngineSettings = {
  appraisalMode: AppraisalMode;
  leaveMode: WorkflowLeaveMode;
  remindersEnabled: boolean;
  escalationEnabled: boolean;
  reminderAfterHours: number;
  escalateAfterHours: number;
};

export const DEFAULT_WORKFLOW_ENGINE_SETTINGS: WorkflowEngineSettings = {
  appraisalMode: "EARLIER",
  leaveMode: "SHADOW",
  remindersEnabled: false,
  escalationEnabled: false,
  reminderAfterHours: 48,
  escalateAfterHours: 120,
};

function hours(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(24 * 60, Math.max(1, Math.round(n)));
}

export function parseWorkflowEngineSettings(value: unknown): WorkflowEngineSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_WORKFLOW_ENGINE_SETTINGS };
  }
  const record = value as Record<string, unknown>;
  const reminderAfterHours = hours(
    record.reminderAfterHours,
    DEFAULT_WORKFLOW_ENGINE_SETTINGS.reminderAfterHours,
  );
  const escalateAfterHours = Math.max(
    reminderAfterHours,
    hours(record.escalateAfterHours, DEFAULT_WORKFLOW_ENGINE_SETTINGS.escalateAfterHours),
  );
  return {
    appraisalMode: record.appraisalMode === "GOVERNANCE" ? "GOVERNANCE" : "EARLIER",
    leaveMode: WORKFLOW_LEAVE_MODES.find((m) => m === record.leaveMode) ?? "SHADOW",
    remindersEnabled: record.remindersEnabled === true,
    escalationEnabled: record.escalationEnabled === true,
    reminderAfterHours,
    escalateAfterHours,
  };
}
