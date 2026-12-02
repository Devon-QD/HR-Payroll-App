/**
 * Shadow comparison: legacy leave route vs engine route — pure.
 *
 * A step agrees when both name the same action and the same assignee (same
 * user, or both a pool on the same capability). Differences are classified
 * so the report can separate intended engine behaviour from real
 * disagreements:
 *   - PERSON_OVERRIDE / DELEGATION / ALTERNATE / AWAY_COVER: engine-only
 *     features (the legacy router has no such concept). AWAY_COVER: the
 *     approver was away with no alternate, so the step went to the next
 *     available person up the chart.
 *   - BOARD_EXCLUDED: the legacy chain would have routed to a Board member;
 *     the engine never does (owner rule: Board is payroll-only).
 *   - ENGINE_FALLBACK: legacy refused to route (submission blocked); the
 *     engine routed via department head or HR.
 *   - OVERRIDDEN: the legacy step was decided through an audited override,
 *     so it names the overrider, not the routed approver.
 *   - POOL_DECIDED: a pool (HR) step that was decided by a specific person —
 *     legacy writes the decider onto the step. Counts as agreement.
 *   - UNEXPLAINED: anything else. Must be zero before the engine can be
 *     made authoritative.
 */

import type { ResolvedRouteStep, WorkflowStepAction } from "@/src/modules/workflow/lib/engine-types";

export type LegacyRouteStep = {
  sequence: number;
  action: WorkflowStepAction;
  /** Null for a pool step not yet decided. */
  assigneeUserId: string | null;
  isPool: boolean;
  capabilityCode: string | null;
  /** True once the step was decided (pool steps then carry the decider). */
  decided: boolean;
  /** Decided through an audited override (legacy writes the overrider onto
   *  the step, so the original assignee is no longer on the row). */
  overridden?: boolean;
};

export type RouteDifferenceCode =
  | "PERSON_OVERRIDE"
  | "DELEGATION"
  | "ALTERNATE"
  | "AWAY_COVER"
  | "BOARD_EXCLUDED"
  | "ENGINE_FALLBACK"
  | "OVERRIDDEN"
  | "UNEXPLAINED";

export type RouteDifference = {
  sequence: number;
  code: RouteDifferenceCode;
  detail: string;
};

export type RouteComparison = {
  /** Every compared step identical. */
  agrees: boolean;
  /** No UNEXPLAINED difference. */
  explained: boolean;
  comparedSteps: number;
  differences: RouteDifference[];
  notes: string[];
};

function sameAssignee(legacy: LegacyRouteStep, engine: ResolvedRouteStep): boolean {
  const enginePool = engine.assignee == null;
  if (legacy.isPool || enginePool) {
    if (!(legacy.isPool && enginePool)) return false;
    return (legacy.capabilityCode ?? null) === (engine.capabilityCode ?? null) || !legacy.capabilityCode;
  }
  return legacy.assigneeUserId === engine.assignee!.userId;
}

function classify(engine: ResolvedRouteStep): RouteDifferenceCode {
  if (engine.delegationKind === "DELEGATION") return "DELEGATION";
  if (engine.delegationKind === "ALTERNATE") return "ALTERNATE";
  if (engine.originalAssigneeUserId && engine.notes.some((n) => n.includes("is away and has no alternate"))) {
    return "AWAY_COVER";
  }
  if (engine.routeSource === "PERSON_OVERRIDE") return "PERSON_OVERRIDE";
  if (engine.notes.some((n) => n.includes("Board member"))) return "BOARD_EXCLUDED";
  return "UNEXPLAINED";
}

/**
 * @param legacy steps that exist on the legacy side (for approve pipelines,
 *   only the steps created so far; later steps are not compared).
 * @param engine the engine's resolution of the same policy.
 * @param legacyError when legacy refused to route (matrix / preview).
 */
export function compareLeaveRoutes(input: {
  legacy: LegacyRouteStep[];
  legacyError?: string | null;
  engine: { ok: true; steps: ResolvedRouteStep[] } | { ok: false; message: string };
}): RouteComparison {
  const differences: RouteDifference[] = [];
  const notes: string[] = [];

  if (input.legacyError) {
    if (!input.engine.ok) {
      notes.push("Both refused to route.");
      return { agrees: true, explained: true, comparedSteps: 0, differences, notes };
    }
    const fallback = input.engine.steps.find(
      (s) => s.routeSource === "DEPARTMENT_HEAD" || s.routeSource === "HR_FALLBACK",
    );
    const code: RouteDifferenceCode = fallback
      ? "ENGINE_FALLBACK"
      : input.engine.steps.some((s) => s.routeSource === "PERSON_OVERRIDE")
        ? "PERSON_OVERRIDE"
        : "UNEXPLAINED";
    differences.push({
      sequence: fallback?.sequence ?? 1,
      code,
      detail: `Legacy refused (${input.legacyError}); engine routed via ${fallback?.routeSource ?? "its route"}.`,
    });
    return {
      agrees: false,
      explained: code !== "UNEXPLAINED",
      comparedSteps: 0,
      differences,
      notes,
    };
  }

  if (!input.engine.ok) {
    differences.push({
      sequence: 1,
      code: "UNEXPLAINED",
      detail: `Engine refused to route: ${input.engine.message}`,
    });
    return { agrees: false, explained: false, comparedSteps: 0, differences, notes };
  }

  const engineBySeq = new Map(input.engine.steps.map((s) => [s.sequence, s]));
  let compared = 0;
  for (const legacy of input.legacy) {
    const engine = engineBySeq.get(legacy.sequence);
    if (!engine) {
      differences.push({
        sequence: legacy.sequence,
        code: "UNEXPLAINED",
        detail: "Legacy has a step the engine route does not.",
      });
      continue;
    }
    compared += 1;
    if (engine.action !== legacy.action) {
      differences.push({
        sequence: legacy.sequence,
        code: "UNEXPLAINED",
        detail: `Action differs: legacy ${legacy.action}, engine ${engine.action}.`,
      });
      continue;
    }
    // A decided pool step carries the decider on the legacy row.
    if (legacy.isPool && engine.assignee == null) continue;
    if (sameAssignee(legacy, engine)) continue;

    differences.push({
      sequence: legacy.sequence,
      code: legacy.overridden ? "OVERRIDDEN" : classify(engine),
      detail: `Legacy ${legacy.isPool ? `pool ${legacy.capabilityCode ?? ""}` : `user ${legacy.assigneeUserId}`}; engine ${engine.assignee ? `user ${engine.assignee.userId}` : `pool ${engine.capabilityCode}`} (${engine.routeSource}).`,
    });
  }

  return {
    agrees: differences.length === 0,
    explained: differences.every((d) => d.code !== "UNEXPLAINED"),
    comparedSteps: compared,
    differences,
    notes,
  };
}
