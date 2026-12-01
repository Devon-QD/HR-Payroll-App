import { describe, expect, it } from "vitest";

import {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  migrateLegacyModeToPipeline,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import type { ResolvedRouteStep } from "@/src/modules/workflow/lib/engine-types";
import {
  definitionCanonicalContent,
  leaveDefinitionSpecsForPipelines,
  pipelineToDefinitionSteps,
} from "@/src/modules/workflow/leave/leave-definitions";
import { compareLeaveRoutes } from "@/src/modules/workflow/leave/leave-route-compare";

describe("leave → engine definitions", () => {
  it("maps every pipeline step kind onto an engine rule, keeping order and kind", () => {
    const steps = pipelineToDefinitionSteps(
      migrateLegacyModeToPipeline("REPORTING_LINE_ACK_THEN_FINAL", "pos-gm"),
    );
    expect(steps.map((s) => [s.sequence, s.action, s.assigneeRule, s.positionId])).toEqual([
      [1, "ACKNOWLEDGE", "REPORTING_LINE", null],
      [2, "ACKNOWLEDGE", "HIGHER_REPORTING_LINE", null],
      [3, "ACKNOWLEDGE", "NAMED_POSITION", "pos-gm"],
    ]);
  });

  it("creates one definition per category for a pipelines map", () => {
    const specs = leaveDefinitionSpecsForPipelines({
      sourceType: "LEAVE_ORG_SETTING",
      sourceKey: "org",
      sourceName: "Organisation default",
      pipelines: DEFAULT_LEAVE_CATEGORY_PIPELINES,
    });
    expect(specs.map((s) => [s.category, s.kind, s.steps.length])).toEqual([
      ["SICK", "ACKNOWLEDGE", 2],
      ["VACATION", "APPROVE", 2],
      ["PERSONAL", "APPROVE", 2],
      ["OTHER", "APPROVE", 2],
    ]);
    expect(specs[1]!.steps[1]).toMatchObject({
      assigneeRule: "CAPABILITY_POOL",
      capabilityCode: "leave.manage",
    });
  });

  it("content hash input is stable and changes when routing changes", () => {
    const [a] = leaveDefinitionSpecsForPipelines({
      sourceType: "x",
      sourceKey: "y",
      sourceName: "z",
      pipelines: DEFAULT_LEAVE_CATEGORY_PIPELINES,
    });
    const reordered = { ...a!, steps: [...a!.steps].reverse() };
    expect(definitionCanonicalContent(reordered)).toBe(definitionCanonicalContent(a!));
    const changed = {
      ...a!,
      steps: a!.steps.map((s) => ({ ...s, capabilityCode: s.capabilityCode ? "hr.other" : null })),
    };
    expect(definitionCanonicalContent(changed)).not.toBe(definitionCanonicalContent(a!));
  });
});

function engineStep(over: Partial<ResolvedRouteStep>): ResolvedRouteStep {
  return {
    sequence: 1,
    action: "APPROVE",
    assigneeRule: "REPORTING_LINE",
    label: null,
    routeSource: "POSITION_CHAIN",
    assignee: {
      userId: "u-sup",
      employeeId: "e-sup",
      positionId: "p",
      positionTitle: "P",
      name: "Sup",
      email: null,
    },
    capabilityCode: null,
    originalAssigneeUserId: null,
    delegationId: null,
    delegationKind: null,
    notes: [],
    reminderAfterHours: null,
    escalateAfterHours: null,
    ...over,
  };
}

const hrPool = engineStep({
  sequence: 2,
  assigneeRule: "CAPABILITY_POOL",
  routeSource: "CAPABILITY_POOL",
  assignee: null,
  capabilityCode: "leave.manage",
});

describe("compareLeaveRoutes", () => {
  it("agrees on identical routes, including a pool step decided by someone", () => {
    const result = compareLeaveRoutes({
      legacy: [
        { sequence: 1, action: "APPROVE", assigneeUserId: "u-sup", isPool: false, capabilityCode: null, decided: true },
        { sequence: 2, action: "APPROVE", assigneeUserId: "u-hr", isPool: true, capabilityCode: "leave.manage", decided: true },
      ],
      engine: { ok: true, steps: [engineStep({}), hrPool] },
    });
    expect(result).toMatchObject({ agrees: true, explained: true, comparedSteps: 2 });
  });

  it("only compares the legacy steps that exist (approve steps are created lazily)", () => {
    const result = compareLeaveRoutes({
      legacy: [
        { sequence: 1, action: "APPROVE", assigneeUserId: "u-sup", isPool: false, capabilityCode: null, decided: false },
      ],
      engine: { ok: true, steps: [engineStep({}), hrPool] },
    });
    expect(result.agrees).toBe(true);
    expect(result.comparedSteps).toBe(1);
  });

  it("classifies engine-only behaviour as explained differences", () => {
    const legacy = [
      { sequence: 1, action: "APPROVE" as const, assigneeUserId: "u-x", isPool: false, capabilityCode: null, decided: false },
    ];
    const cases: Array<[Partial<ResolvedRouteStep>, string]> = [
      [{ delegationKind: "DELEGATION", delegationId: "d" }, "DELEGATION"],
      [{ delegationKind: "ALTERNATE", delegationId: "a" }, "ALTERNATE"],
      [{ routeSource: "PERSON_OVERRIDE" }, "PERSON_OVERRIDE"],
      [{ notes: ["Skipped Pos: held by a Board member (payroll-only)."] }, "BOARD_EXCLUDED"],
      [{}, "UNEXPLAINED"],
    ];
    for (const [over, code] of cases) {
      const result = compareLeaveRoutes({ legacy, engine: { ok: true, steps: [engineStep(over)] } });
      expect(result.agrees).toBe(false);
      expect(result.differences[0]!.code).toBe(code);
      expect(result.explained).toBe(code !== "UNEXPLAINED");
    }
  });

  it("flags overridden legacy steps, action mismatches and engine refusals", () => {
    expect(
      compareLeaveRoutes({
        legacy: [
          { sequence: 1, action: "APPROVE", assigneeUserId: "u-hr", isPool: false, capabilityCode: null, decided: true, overridden: true },
        ],
        engine: { ok: true, steps: [engineStep({})] },
      }).differences[0]!.code,
    ).toBe("OVERRIDDEN");
    expect(
      compareLeaveRoutes({
        legacy: [
          { sequence: 1, action: "ACKNOWLEDGE", assigneeUserId: "u-sup", isPool: false, capabilityCode: null, decided: false },
        ],
        engine: { ok: true, steps: [engineStep({})] },
      }).explained,
    ).toBe(false);
    expect(
      compareLeaveRoutes({ legacy: [], engine: { ok: false, message: "no" } }).explained,
    ).toBe(false);
  });

  it("legacy refusal + engine fallback is an explained difference; both refusing agrees", () => {
    const fallback = compareLeaveRoutes({
      legacy: [],
      legacyError: "No reporting line",
      engine: { ok: true, steps: [engineStep({ routeSource: "HR_FALLBACK", assignee: null, capabilityCode: "leave.manage" })] },
    });
    expect(fallback.differences[0]!.code).toBe("ENGINE_FALLBACK");
    expect(fallback.explained).toBe(true);
    expect(
      compareLeaveRoutes({ legacy: [], legacyError: "x", engine: { ok: false, message: "y" } }).agrees,
    ).toBe(true);
  });
});
