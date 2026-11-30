import { describe, expect, it } from "vitest";

import {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  defaultLeaveCategoryPipelines,
  getPipelineForCategory,
  leavePipelineTerminalForKind,
  migrateLegacyLeaveWorkflowToCategoryPipelines,
  migrateLegacyModeToPipeline,
  parseLeaveCategoryPipeline,
  parseLeaveCategoryPipelineSnapshot,
  parseLeaveCategoryPipelines,
  resolveLeaveCategoryPipelineKey,
  snapshotLeaveCategoryPipeline,
  validateLeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import { parseLeaveWorkflowSettings } from "@/src/modules/hr/lib/leave-workflow-settings";

describe("DEFAULT_LEAVE_CATEGORY_PIPELINES", () => {
  it("defines SICK as ACKNOWLEDGE: supervisor then HR (leave.manage)", () => {
    const sick = DEFAULT_LEAVE_CATEGORY_PIPELINES.SICK;
    expect(sick.kind).toBe("ACKNOWLEDGE");
    expect(leavePipelineTerminalForKind(sick.kind)).toBe("RECEIVED");
    expect(sick.steps.map((step) => step.assigneeKind)).toEqual([
      "IMMEDIATE_SUPERVISOR",
      "CAPABILITY",
    ]);
    expect(sick.steps[1]?.capabilityCode).toBe("leave.manage");
  });

  it("defines VACATION as APPROVE: one manager then HR verification", () => {
    const vacation = DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION;
    expect(vacation.kind).toBe("APPROVE");
    expect(leavePipelineTerminalForKind(vacation.kind)).toBe(
      "APPROVED_OR_REJECTED",
    );
    expect(vacation.steps.map((step) => step.assigneeKind)).toEqual([
      "IMMEDIATE_SUPERVISOR",
      "CAPABILITY",
    ]);
    expect(vacation.steps[1]?.capabilityCode).toBe("leave.manage");
  });

  it("starts PERSONAL and OTHER as APPROVE like vacation (manager then HR)", () => {
    expect(DEFAULT_LEAVE_CATEGORY_PIPELINES.PERSONAL.kind).toBe("APPROVE");
    expect(DEFAULT_LEAVE_CATEGORY_PIPELINES.OTHER.kind).toBe("APPROVE");
    expect(
      DEFAULT_LEAVE_CATEGORY_PIPELINES.PERSONAL.steps.map((s) => s.assigneeKind),
    ).toEqual(
      DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION.steps.map((s) => s.assigneeKind),
    );
    expect(
      DEFAULT_LEAVE_CATEGORY_PIPELINES.OTHER.steps.map((s) => s.assigneeKind),
    ).toEqual(
      DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION.steps.map((s) => s.assigneeKind),
    );
  });
});

describe("parseLeaveCategoryPipeline / parseLeaveCategoryPipelines", () => {
  it("falls back when steps are empty or invalid", () => {
    const fallback = DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION;
    expect(parseLeaveCategoryPipeline({ kind: "APPROVE", steps: [] }, fallback)).toEqual(
      fallback,
    );
    expect(
      parseLeaveCategoryPipeline(
        {
          kind: "APPROVE",
          steps: [{ assigneeKind: "CAPABILITY" }],
        },
        fallback,
      ),
    ).toEqual(fallback);
  });

  it("parses a valid custom pipeline and fills missing categories from fallback", () => {
    const parsed = parseLeaveCategoryPipelines({
      SICK: {
        kind: "ACKNOWLEDGE",
        steps: [
          { assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Boss" },
          {
            assigneeKind: "CAPABILITY",
            capabilityCode: "leave.manage",
          },
        ],
      },
    });

    expect(parsed.SICK.steps).toHaveLength(2);
    expect(parsed.SICK.steps[0]?.label).toBe("Boss");
    expect(parsed.VACATION).toEqual(DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION);
    expect(parsed.PERSONAL).toEqual(DEFAULT_LEAVE_CATEGORY_PIPELINES.PERSONAL);
    expect(parsed.OTHER).toEqual(DEFAULT_LEAVE_CATEGORY_PIPELINES.OTHER);
  });

  it("rejects POSITION steps without positionId", () => {
    const fallback = DEFAULT_LEAVE_CATEGORY_PIPELINES.OTHER;
    expect(
      parseLeaveCategoryPipeline(
        {
          kind: "APPROVE",
          steps: [{ assigneeKind: "POSITION" }],
        },
        fallback,
      ),
    ).toEqual(fallback);
  });
});

describe("migrateLegacyLeaveWorkflowToCategoryPipelines", () => {
  it("maps MANAGER_THEN_HR to supervisor → leave.manage for every category", () => {
    const pipelines = migrateLegacyLeaveWorkflowToCategoryPipelines({
      mode: "MANAGER_THEN_HR",
      finalApproverPositionId: null,
    });

    for (const key of ["SICK", "VACATION", "PERSONAL", "OTHER"] as const) {
      expect(pipelines[key].kind).toBe("APPROVE");
      expect(pipelines[key].steps.map((s) => s.assigneeKind)).toEqual([
        "IMMEDIATE_SUPERVISOR",
        "CAPABILITY",
      ]);
      expect(pipelines[key].steps[1]?.capabilityCode).toBe("leave.manage");
    }
  });

  it("maps DIRECT_MANAGER to a single supervisor approve step", () => {
    const pipeline = migrateLegacyModeToPipeline("DIRECT_MANAGER", null);
    expect(pipeline).toEqual({
      kind: "APPROVE",
      steps: [
        {
          assigneeKind: "IMMEDIATE_SUPERVISOR",
          capabilityCode: null,
          positionId: null,
          label: "Immediate supervisor",
        },
      ],
    });
  });

  it("maps REPORTING_LINE_ACK_THEN_FINAL to ACK with final POSITION when set", () => {
    const pipeline = migrateLegacyModeToPipeline(
      "REPORTING_LINE_ACK_THEN_FINAL",
      "pos_gm",
    );
    expect(pipeline.kind).toBe("ACKNOWLEDGE");
    expect(pipeline.steps.map((s) => s.assigneeKind)).toEqual([
      "IMMEDIATE_SUPERVISOR",
      "REPORTING_LINE_MANAGER",
      "POSITION",
    ]);
    expect(pipeline.steps[2]?.positionId).toBe("pos_gm");
  });

  it("maps FINAL_ONLY and MANAGER_THEN_FINAL using the final position id", () => {
    expect(
      migrateLegacyModeToPipeline("FINAL_ONLY", "pos_gm").steps.map(
        (s) => s.assigneeKind,
      ),
    ).toEqual(["POSITION"]);
    expect(
      migrateLegacyModeToPipeline("MANAGER_THEN_FINAL", "pos_gm").steps.map(
        (s) => s.assigneeKind,
      ),
    ).toEqual(["IMMEDIATE_SUPERVISOR", "POSITION"]);
  });
});

describe("parseLeaveWorkflowSettings migration", () => {
  it("uses product defaults when value is missing", () => {
    const parsed = parseLeaveWorkflowSettings(null);
    expect(parsed.categoryPipelinesSource).toBe("default");
    expect(parsed.categoryPipelines.SICK.kind).toBe("ACKNOWLEDGE");
    expect(parsed.categoryPipelines.VACATION.kind).toBe("APPROVE");
  });

  it("migrates legacy single-mode JSON without categoryPipelines", () => {
    const parsed = parseLeaveWorkflowSettings({
      mode: "DIRECT_MANAGER",
      finalApproverPositionId: null,
      requireAllAcksBeforeFinal: true,
      ackOrder: "ANY",
    });

    expect(parsed.categoryPipelinesSource).toBe("migrated");
    expect(parsed.mode).toBe("DIRECT_MANAGER");
    expect(parsed.categoryPipelines.VACATION.steps).toHaveLength(1);
    expect(parsed.categoryPipelines.SICK.steps[0]?.assigneeKind).toBe(
      "IMMEDIATE_SUPERVISOR",
    );
  });

  it("keeps stored categoryPipelines and marks source stored", () => {
    const pipelines = defaultLeaveCategoryPipelines();
    pipelines.OTHER = {
      kind: "APPROVE",
      steps: [
        {
          assigneeKind: "POSITION",
          positionId: "pos_hr",
          capabilityCode: null,
          label: "HR desk",
        },
      ],
    };

    const parsed = parseLeaveWorkflowSettings({
      mode: "MANAGER_THEN_HR",
      finalApproverPositionId: null,
      requireAllAcksBeforeFinal: true,
      ackOrder: "ANY",
      categoryPipelines: pipelines,
    });

    expect(parsed.categoryPipelinesSource).toBe("stored");
    expect(parsed.categoryPipelines.OTHER.steps[0]?.positionId).toBe("pos_hr");
    expect(parsed.categoryPipelines.SICK.kind).toBe("ACKNOWLEDGE");
  });
});

describe("snapshotLeaveCategoryPipeline", () => {
  it("serializes category, kind, terminal, and steps", () => {
    const snapshot = snapshotLeaveCategoryPipeline({
      category: "SICK",
      pipeline: DEFAULT_LEAVE_CATEGORY_PIPELINES.SICK,
      capturedAt: "2026-11-27T12:00:00.000Z",
    });

    expect(snapshot).toEqual({
      version: 1,
      category: "SICK",
      kind: "ACKNOWLEDGE",
      terminal: "RECEIVED",
      steps: DEFAULT_LEAVE_CATEGORY_PIPELINES.SICK.steps,
      capturedAt: "2026-11-27T12:00:00.000Z",
    });

    expect(parseLeaveCategoryPipelineSnapshot(snapshot)).toEqual(snapshot);
  });

  it("resolves unknown leave type categories to OTHER", () => {
    expect(resolveLeaveCategoryPipelineKey("STUDY")).toBe("OTHER");
    expect(
      getPipelineForCategory(DEFAULT_LEAVE_CATEGORY_PIPELINES, "STUDY").kind,
    ).toBe("APPROVE");
  });
});

describe("validateLeaveCategoryPipelines", () => {
  it("reports empty steps and missing capability/position targets", () => {
    const pipelines = defaultLeaveCategoryPipelines();
    pipelines.VACATION = { kind: "APPROVE", steps: [] };
    pipelines.OTHER = {
      kind: "APPROVE",
      steps: [{ assigneeKind: "POSITION", positionId: null, capabilityCode: null }],
    };

    const errors = validateLeaveCategoryPipelines(pipelines);
    expect(errors.some((error) => error.startsWith("VACATION:"))).toBe(true);
    expect(errors.some((error) => error.includes("positionId"))).toBe(true);
  });
});
