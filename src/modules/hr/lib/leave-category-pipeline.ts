/**
 * Per-category leave pipelines stored on DomainSetting `leave.workflow`.
 *
 * Complements the legacy single-mode fields (`mode`, `finalApproverPositionId`, …).
 * Runtime and UI agents should prefer these helpers over inventing a separate BPM.
 *
 * Keep this module free of Node / Prisma client imports — shared by client UI.
 */

/** Narrow legacy mode union — keep in sync with `LEAVE_WORKFLOW_MODES`. */
export type LeaveWorkflowModeForMigrate =
  | "MANAGER_THEN_HR"
  | "DIRECT_MANAGER"
  | "REPORTING_LINE_ACK_THEN_FINAL"
  | "FINAL_ONLY"
  | "MANAGER_THEN_FINAL";

/** Categories that own a pipeline configuration. */
export const LEAVE_CATEGORY_PIPELINE_KEYS = [
  "SICK",
  "VACATION",
  "PERSONAL",
  "OTHER",
] as const;

export type LeaveCategoryPipelineKey =
  (typeof LEAVE_CATEGORY_PIPELINE_KEYS)[number];

export const LEAVE_PIPELINE_KINDS = ["ACKNOWLEDGE", "APPROVE"] as const;

export type LeavePipelineKind = (typeof LEAVE_PIPELINE_KINDS)[number];

export const LEAVE_PIPELINE_ASSIGNEE_KINDS = [
  "IMMEDIATE_SUPERVISOR",
  "REPORTING_LINE_MANAGER",
  "CAPABILITY",
  "POSITION",
] as const;

export type LeavePipelineAssigneeKind =
  (typeof LEAVE_PIPELINE_ASSIGNEE_KINDS)[number];

/**
 * Terminal outcome implied by pipeline kind (not stored as a step).
 * ACKNOWLEDGE → RECEIVED; APPROVE → APPROVED | REJECTED.
 */
export type LeavePipelineTerminal =
  | "RECEIVED"
  | "APPROVED_OR_REJECTED";

export type LeaveCategoryPipelineStep = {
  assigneeKind: LeavePipelineAssigneeKind;
  /** Required when assigneeKind is CAPABILITY (e.g. `leave.manage`). */
  capabilityCode?: string | null;
  /** Required when assigneeKind is POSITION. */
  positionId?: string | null;
  /** Optional display label for config UI / snapshots. */
  label?: string | null;
};

export type LeaveCategoryPipeline = {
  kind: LeavePipelineKind;
  steps: LeaveCategoryPipelineStep[];
  /** When true, the employee or HR confirms return after the absence. */
  returnToDutyRequired?: boolean;
};

export type LeaveCategoryPipelines = Record<
  LeaveCategoryPipelineKey,
  LeaveCategoryPipeline
>;

/** JSON snapshot frozen on leave submit for the request’s leave-type category. */
export type LeaveCategoryPipelineSnapshot = {
  version: 1;
  category: LeaveCategoryPipelineKey;
  kind: LeavePipelineKind;
  terminal: LeavePipelineTerminal;
  steps: LeaveCategoryPipelineStep[];
  capturedAt: string;
  returnToDutyRequired?: boolean;
};

export const LEAVE_MANAGE_CAPABILITY_CODE = "leave.manage";

const PIPELINE_KEY_SET = new Set<string>(LEAVE_CATEGORY_PIPELINE_KEYS);
const KIND_SET = new Set<string>(LEAVE_PIPELINE_KINDS);
const ASSIGNEE_SET = new Set<string>(LEAVE_PIPELINE_ASSIGNEE_KINDS);

function step(
  assigneeKind: LeavePipelineAssigneeKind,
  extras?: Partial<
    Pick<LeaveCategoryPipelineStep, "capabilityCode" | "positionId" | "label">
  >,
): LeaveCategoryPipelineStep {
  return {
    assigneeKind,
    capabilityCode: extras?.capabilityCode ?? null,
    positionId: extras?.positionId ?? null,
    label: extras?.label ?? null,
  };
}

/**
 * Product defaults aligned to contract-year leave operations:
 * - Sick: one supervisory acknowledgement, then HR (no Decline for ordinary sick).
 * - Vacation / Personal: one managerial decision, then HR verification.
 * - Other: same as vacation (configurable).
 *
 * A second reporting-line manager step is optional (not default). Higher officers
 * may still be given a REPORTING_LINE_MANAGER or POSITION step when policy requires it.
 */
export const DEFAULT_LEAVE_CATEGORY_PIPELINES: LeaveCategoryPipelines = {
  SICK: {
    kind: "ACKNOWLEDGE",
    steps: [
      step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" }),
      step("CAPABILITY", {
        capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
        label: "HR verification",
      }),
    ],
  },
  VACATION: {
    kind: "APPROVE",
    steps: [
      step("IMMEDIATE_SUPERVISOR", {
        label: "Authorized manager or eligible officer",
      }),
      step("CAPABILITY", {
        capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
        label: "HR verification",
      }),
    ],
  },
  PERSONAL: {
    kind: "APPROVE",
    steps: [
      step("IMMEDIATE_SUPERVISOR", {
        label: "Authorized manager or eligible officer",
      }),
      step("CAPABILITY", {
        capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
        label: "HR verification",
      }),
    ],
  },
  OTHER: {
    kind: "APPROVE",
    steps: [
      step("IMMEDIATE_SUPERVISOR", {
        label: "Authorized manager or eligible officer",
      }),
      step("CAPABILITY", {
        capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
        label: "HR verification",
      }),
    ],
  },
};

export function isLeaveCategoryPipelineKey(
  value: unknown,
): value is LeaveCategoryPipelineKey {
  return typeof value === "string" && PIPELINE_KEY_SET.has(value);
}

export function isLeavePipelineKind(
  value: unknown,
): value is LeavePipelineKind {
  return typeof value === "string" && KIND_SET.has(value);
}

export function isLeavePipelineAssigneeKind(
  value: unknown,
): value is LeavePipelineAssigneeKind {
  return typeof value === "string" && ASSIGNEE_SET.has(value);
}

export function leavePipelineTerminalForKind(
  kind: LeavePipelineKind,
): LeavePipelineTerminal {
  return kind === "ACKNOWLEDGE" ? "RECEIVED" : "APPROVED_OR_REJECTED";
}

export function cloneLeaveCategoryPipeline(
  pipeline: LeaveCategoryPipeline,
): LeaveCategoryPipeline {
  return {
    kind: pipeline.kind,
    steps: pipeline.steps.map((item) => ({
      assigneeKind: item.assigneeKind,
      capabilityCode: item.capabilityCode ?? null,
      positionId: item.positionId ?? null,
      label: item.label ?? null,
    })),
    ...(pipeline.returnToDutyRequired ? { returnToDutyRequired: true } : {}),
  };
}

export function cloneLeaveCategoryPipelines(
  pipelines: LeaveCategoryPipelines,
): LeaveCategoryPipelines {
  return {
    SICK: cloneLeaveCategoryPipeline(pipelines.SICK),
    VACATION: cloneLeaveCategoryPipeline(pipelines.VACATION),
    PERSONAL: cloneLeaveCategoryPipeline(pipelines.PERSONAL),
    OTHER: cloneLeaveCategoryPipeline(pipelines.OTHER),
  };
}

export function defaultLeaveCategoryPipelines(): LeaveCategoryPipelines {
  return cloneLeaveCategoryPipelines(DEFAULT_LEAVE_CATEGORY_PIPELINES);
}

/**
 * Map LeaveType.category (or inferred) onto a pipeline key.
 * Unknown values fall through to OTHER.
 */
export function resolveLeaveCategoryPipelineKey(
  category: LeaveCategoryPipelineKey | string | null | undefined,
): LeaveCategoryPipelineKey {
  if (isLeaveCategoryPipelineKey(category)) {
    return category;
  }
  return "OTHER";
}

function parseStep(value: unknown): LeaveCategoryPipelineStep | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (!isLeavePipelineAssigneeKind(record.assigneeKind)) {
    return null;
  }

  const capabilityCode =
    typeof record.capabilityCode === "string" &&
    record.capabilityCode.trim().length > 0
      ? record.capabilityCode.trim()
      : null;
  const positionId =
    typeof record.positionId === "string" && record.positionId.trim().length > 0
      ? record.positionId.trim()
      : null;
  const label =
    typeof record.label === "string" && record.label.trim().length > 0
      ? record.label.trim()
      : null;

  if (record.assigneeKind === "CAPABILITY" && !capabilityCode) {
    return null;
  }
  if (record.assigneeKind === "POSITION" && !positionId) {
    return null;
  }

  return {
    assigneeKind: record.assigneeKind,
    capabilityCode:
      record.assigneeKind === "CAPABILITY" ? capabilityCode : null,
    positionId: record.assigneeKind === "POSITION" ? positionId : null,
    label,
  };
}

export function parseLeaveCategoryPipeline(
  value: unknown,
  fallback: LeaveCategoryPipeline,
): LeaveCategoryPipeline {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return cloneLeaveCategoryPipeline(fallback);
  }

  const record = value as Record<string, unknown>;
  const kind = isLeavePipelineKind(record.kind) ? record.kind : fallback.kind;
  const rawSteps = Array.isArray(record.steps) ? record.steps : null;

  if (!rawSteps || rawSteps.length === 0) {
    return cloneLeaveCategoryPipeline({ ...fallback, kind });
  }

  const steps = rawSteps
    .map((item) => parseStep(item))
    .filter((item): item is LeaveCategoryPipelineStep => item !== null);

  if (steps.length === 0) {
    return cloneLeaveCategoryPipeline({ ...fallback, kind });
  }

  return {
    kind,
    steps,
    ...(record.returnToDutyRequired === true
      ? { returnToDutyRequired: true }
      : {}),
  };
}

/**
 * Best-effort reconstruction of a single pipeline from the legacy org-wide mode
 * so existing orgs keep equivalent routing until they reconfigure per category.
 */
export function migrateLegacyModeToPipeline(
  mode: LeaveWorkflowModeForMigrate,
  finalApproverPositionId: string | null,
): LeaveCategoryPipeline {
  switch (mode) {
    case "DIRECT_MANAGER":
      return {
        kind: "APPROVE",
        steps: [step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" })],
      };
    case "FINAL_ONLY":
      return {
        kind: "APPROVE",
        steps: finalApproverPositionId
          ? [
              step("POSITION", {
                positionId: finalApproverPositionId,
                label: "Final approver",
              }),
            ]
          : [step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" })],
      };
    case "MANAGER_THEN_FINAL":
      return {
        kind: "APPROVE",
        steps: [
          step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" }),
          ...(finalApproverPositionId
            ? [
                step("POSITION", {
                  positionId: finalApproverPositionId,
                  label: "Final approver",
                }),
              ]
            : [
                step("CAPABILITY", {
                  capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
                  label: "Leave managers",
                }),
              ]),
        ],
      };
    case "REPORTING_LINE_ACK_THEN_FINAL":
      return {
        kind: "ACKNOWLEDGE",
        steps: [
          step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" }),
          step("REPORTING_LINE_MANAGER", { label: "Reporting-line manager" }),
          ...(finalApproverPositionId
            ? [
                step("POSITION", {
                  positionId: finalApproverPositionId,
                  label: "Final approver",
                }),
              ]
            : [
                step("CAPABILITY", {
                  capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
                  label: "Leave managers",
                }),
              ]),
        ],
      };
    case "MANAGER_THEN_HR":
    default:
      return {
        kind: "APPROVE",
        steps: [
          step("IMMEDIATE_SUPERVISOR", { label: "Immediate supervisor" }),
          step("CAPABILITY", {
            capabilityCode: LEAVE_MANAGE_CAPABILITY_CODE,
            label: "Leave managers",
          }),
        ],
      };
  }
}

/**
 * Apply the same legacy-derived pipeline to every category so single-mode orgs
 * keep working after the schema evolves.
 */
export function migrateLegacyLeaveWorkflowToCategoryPipelines(input: {
  mode: LeaveWorkflowModeForMigrate;
  finalApproverPositionId: string | null;
}): LeaveCategoryPipelines {
  const pipeline = migrateLegacyModeToPipeline(
    input.mode,
    input.finalApproverPositionId,
  );
  return {
    SICK: cloneLeaveCategoryPipeline(pipeline),
    VACATION: cloneLeaveCategoryPipeline(pipeline),
    PERSONAL: cloneLeaveCategoryPipeline(pipeline),
    OTHER: cloneLeaveCategoryPipeline(pipeline),
  };
}

/**
 * Parse `categoryPipelines` from DomainSetting JSON.
 * Missing / partial maps fill from `fallback` (defaults or legacy migrate).
 */
export function parseLeaveCategoryPipelines(
  value: unknown,
  fallback: LeaveCategoryPipelines = DEFAULT_LEAVE_CATEGORY_PIPELINES,
): LeaveCategoryPipelines {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return cloneLeaveCategoryPipelines(fallback);
  }

  const record = value as Record<string, unknown>;
  const result = {} as LeaveCategoryPipelines;

  for (const key of LEAVE_CATEGORY_PIPELINE_KEYS) {
    result[key] = parseLeaveCategoryPipeline(record[key], fallback[key]);
  }

  return result;
}

/**
 * Whether raw DomainSetting JSON already carries a categoryPipelines object
 * (even if partial / invalid — parse will fill gaps).
 */
export function leaveWorkflowValueHasCategoryPipelines(
  value: unknown,
): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.categoryPipelines !== undefined &&
    record.categoryPipelines !== null &&
    typeof record.categoryPipelines === "object" &&
    !Array.isArray(record.categoryPipelines)
  );
}

/**
 * Resolve pipelines for a settings record: use stored categoryPipelines when
 * present; otherwise migrate from legacy single-mode fields.
 */
export function resolveLeaveCategoryPipelinesFromSettings(settings: {
  mode: LeaveWorkflowModeForMigrate;
  finalApproverPositionId: string | null;
  categoryPipelines?: LeaveCategoryPipelines | null;
}): LeaveCategoryPipelines {
  if (settings.categoryPipelines) {
    return cloneLeaveCategoryPipelines(settings.categoryPipelines);
  }

  return migrateLegacyLeaveWorkflowToCategoryPipelines({
    mode: settings.mode,
    finalApproverPositionId: settings.finalApproverPositionId,
  });
}

/**
 * Look up one category’s pipeline.
 * PERSONAL falls back to OTHER when PERSONAL was not configured distinctly
 * (same steps reference as OTHER after parse always exists — use explicit
 * `personalSharesOther` only when PERSONAL equals OTHER by identity of config).
 *
 * For resolution: always return the PERSONAL key from the map (defaults /
 * migrate always populate it). Callers that want “share OTHER” can copy OTHER
 * into PERSONAL via save.
 */
export function getPipelineForCategory(
  pipelines: LeaveCategoryPipelines,
  category: LeaveCategoryPipelineKey | string | null | undefined,
): LeaveCategoryPipeline {
  const key = resolveLeaveCategoryPipelineKey(category);
  return cloneLeaveCategoryPipeline(pipelines[key]);
}

/** Serialize policy at submit time for a leave type’s category. */
export function snapshotLeaveCategoryPipeline(input: {
  category: LeaveCategoryPipelineKey | string | null | undefined;
  pipeline: LeaveCategoryPipeline;
  capturedAt?: string;
}): LeaveCategoryPipelineSnapshot {
  const category = resolveLeaveCategoryPipelineKey(input.category);
  const pipeline = cloneLeaveCategoryPipeline(input.pipeline);

  return {
    version: 1,
    category,
    kind: pipeline.kind,
    terminal: leavePipelineTerminalForKind(pipeline.kind),
    steps: pipeline.steps,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    ...(pipeline.returnToDutyRequired ? { returnToDutyRequired: true } : {}),
  };
}

export function parseLeaveCategoryPipelineSnapshot(
  value: unknown,
): LeaveCategoryPipelineSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (record.version !== 1) {
    return null;
  }
  if (!isLeaveCategoryPipelineKey(record.category)) {
    return null;
  }
  if (!isLeavePipelineKind(record.kind)) {
    return null;
  }

  const parsed = parseLeaveCategoryPipeline(
    { kind: record.kind, steps: record.steps },
    DEFAULT_LEAVE_CATEGORY_PIPELINES[record.category],
  );

  const capturedAt =
    typeof record.capturedAt === "string" && record.capturedAt.length > 0
      ? record.capturedAt
      : new Date(0).toISOString();

  return {
    version: 1,
    category: record.category,
    kind: parsed.kind,
    terminal: leavePipelineTerminalForKind(parsed.kind),
    steps: parsed.steps,
    capturedAt,
    ...(record.returnToDutyRequired === true
      ? { returnToDutyRequired: true }
      : {}),
  };
}

export function leavePipelineKindLabel(kind: LeavePipelineKind): string {
  switch (kind) {
    case "ACKNOWLEDGE":
      return "Record";
    case "APPROVE":
      return "Approve";
    default:
      return kind;
  }
}

export function leavePipelineAssigneeKindLabel(
  kind: LeavePipelineAssigneeKind,
): string {
  switch (kind) {
    case "IMMEDIATE_SUPERVISOR":
      return "Reporting officer";
    case "REPORTING_LINE_MANAGER":
      return "Next officer up the line";
    case "CAPABILITY":
      return "HR";
    case "POSITION":
      return "A specific position";
    default:
      return kind;
  }
}

/** Short guidance shown above each category tab in the workflow editor. */
export function leaveCategoryPipelineGuidance(
  key: LeaveCategoryPipelineKey,
): string {
  switch (key) {
    case "SICK":
      return "Sick leave is recorded: the reporting officer confirms the absence, then HR records the days and the balance left.";
    case "VACATION":
      return "Vacation is approved in advance by the reporting officer, then HR. The balance follows the contract year.";
    case "PERSONAL":
      return "Personal leave follows the same approval path as vacation. When personal days come from vacation, that balance is reduced.";
    case "OTHER":
      return "Other leave follows the vacation path unless you add another officer or a specific position.";
    default:
      return "";
  }
}

export function leaveCategoryPipelineKeyLabel(
  key: LeaveCategoryPipelineKey,
): string {
  switch (key) {
    case "SICK":
      return "Sick";
    case "VACATION":
      return "Vacation";
    case "PERSONAL":
      return "Personal";
    case "OTHER":
      return "Other";
    default:
      return key;
  }
}

/** Validation errors for a pipelines map (empty steps, missing capability/position). */
export function validateLeaveCategoryPipelines(
  pipelines: LeaveCategoryPipelines,
): string[] {
  const errors: string[] = [];

  for (const key of LEAVE_CATEGORY_PIPELINE_KEYS) {
    const pipeline = pipelines[key];
    if (!pipeline.steps.length) {
      errors.push(`${key}: at least one step is required.`);
      continue;
    }

    pipeline.steps.forEach((item, index) => {
      const stepLabel = `${key} step ${index + 1}`;
      if (item.assigneeKind === "CAPABILITY" && !item.capabilityCode) {
        errors.push(`${stepLabel}: capabilityCode is required.`);
      }
      if (item.assigneeKind === "POSITION" && !item.positionId) {
        errors.push(`${stepLabel}: positionId is required.`);
      }
    });
  }

  return errors;
}

/**
 * Short config-UI preview, e.g. “Supervisor then HR (acknowledge → received)”.
 */
export function leaveCategoryPipelinePreviewLine(
  pipeline: LeaveCategoryPipeline,
): string {
  const stepCount = pipeline.steps.length;
  const hasSupervisor = pipeline.steps.some(
    (item) => item.assigneeKind === "IMMEDIATE_SUPERVISOR",
  );
  const hasHigherOfficer = pipeline.steps.some(
    (item) => item.assigneeKind === "REPORTING_LINE_MANAGER",
  );
  const hasHrPool = pipeline.steps.some(
    (item) =>
      item.assigneeKind === "CAPABILITY" &&
      (item.capabilityCode === LEAVE_MANAGE_CAPABILITY_CODE ||
        item.capabilityCode === "leave.approve"),
  );
  const hasNamedPosition = pipeline.steps.some(
    (item) => item.assigneeKind === "POSITION",
  );

  const action =
    pipeline.kind === "ACKNOWLEDGE" ? "acknowledge → received" : "approve → HR";

  if (
    stepCount === 2 &&
    hasSupervisor &&
    hasHrPool &&
    !hasHigherOfficer &&
    !hasNamedPosition
  ) {
    return pipeline.kind === "ACKNOWLEDGE"
      ? "Reporting officer, then HR records it"
      : "Reporting officer approves, then HR";
  }

  const parts: string[] = [];
  if (hasSupervisor) {
    parts.push("supervisor");
  }
  if (hasHigherOfficer) {
    parts.push("higher officer");
  }
  if (hasHrPool) {
    parts.push("HR");
  }
  if (hasNamedPosition) {
    parts.push("named position");
  }

  if (parts.length === 0) {
    return pipeline.kind === "ACKNOWLEDGE"
      ? "Resolves to received"
      : "Resolves to approved or rejected";
  }

  if (parts.length === 1) {
    return `${parts[0]} only (${action})`;
  }

  if (parts.length === 2) {
    return `${parts[0]} then ${parts[1]} (${action})`;
  }

  return `${parts.slice(0, -1).join(", ")} then ${parts[parts.length - 1]} (${action})`;
}

/** Read-only leave-type form copy: “Uses Sick pipeline”. */
export function leaveTypeUsesPipelineLabel(
  category: LeaveCategoryPipelineKey | string | null | undefined,
): string {
  const key = resolveLeaveCategoryPipelineKey(category);
  return `Uses ${leaveCategoryPipelineKeyLabel(key)} pipeline`;
}
