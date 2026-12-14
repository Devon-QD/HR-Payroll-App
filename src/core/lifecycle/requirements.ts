/**
 * The contract that connects modules across a person's employment.
 *
 * A module that owns a fact (payroll, assets, leave, policies, documents,
 * contracts, access) reports it as a RequirementFact. Nothing here stores a
 * status: it is worked out from the owning module each time it is read, so it
 * cannot disagree with that module and needs no onboarding case to exist.
 *
 * Pure: no Prisma, no React.
 */

export const AREAS = [
  "EMPLOYMENT",
  "PLACEMENT",
  "LEAVE",
  "AUTHORITY",
  "PAYROLL",
  "ASSETS",
  "ACCESS",
  "DOCUMENTS",
  "POLICIES",
  "PROBATION",
] as const;
export type LifecycleArea = (typeof AREAS)[number];

/** What a requirement holds back while it is not settled. */
export type Gate =
  | "COMMENCE"
  /** Only the area it belongs to, e.g. no salary holds back payroll alone. */
  | "AREA"
  | "FINAL_COMPLETION"
  | "FINAL_CLEARANCE";

export type RequirementState =
  | "MET"
  /** Entered, but somebody still has to check it. Never counts as met. */
  | "AWAITING_CHECK"
  | "OUTSTANDING"
  | "NOT_APPLICABLE"
  /** The module could not answer. Never counts as met. */
  | "UNKNOWN";

export type RequirementFact = {
  /** Stable, e.g. "payroll:salary". Not a permission code, hence the colon. Unique within one person's facts. */
  key: string;
  area: LifecycleArea;
  label: string;
  state: RequirementState;
  /** Plain words, with no amounts or other restricted detail. */
  reason: string | null;
  /** Empty for something optional. */
  gates: Gate[];
  /** Who has to act next. */
  waitingOn: "EMPLOYEE" | "HR" | "PAYROLL" | "ICT" | "ADMINISTRATION" | "SUPERVISOR" | null;
  /** The owning module's own screen where it gets settled. */
  href: string | null;
  /** The day it has to be settled by, when it has one. */
  dueOn?: string;
};

export type AreaReadiness = {
  area: LifecycleArea;
  ready: boolean;
  blockers: RequirementFact[];
};

const SETTLED: ReadonlySet<RequirementState> = new Set(["MET", "NOT_APPLICABLE"]);

export function isSettled(fact: Pick<RequirementFact, "state">): boolean {
  return SETTLED.has(fact.state);
}

/** Everything unsettled that holds back this gate. */
export function blockersFor(facts: RequirementFact[], gate: Gate): RequirementFact[] {
  return facts.filter((fact) => fact.gates.includes(gate) && !isSettled(fact));
}

/**
 * Each area stands alone: a missing salary never holds back leave or assets.
 * An area no module reported on is left out, not shown as ready.
 */
export function readinessByArea(facts: RequirementFact[]): AreaReadiness[] {
  return AREAS.flatMap((area) => {
    const own = facts.filter((fact) => fact.area === area);
    if (own.length === 0) return [];
    const blockers = blockersFor(own, "AREA");
    return [{ area, ready: blockers.length === 0, blockers }];
  });
}

export type FactProvider<Context> = {
  /** Named in the UNKNOWN fact when the provider fails. */
  area: LifecycleArea;
  label: string;
  load: (context: Context) => Promise<RequirementFact[]>;
};

/**
 * Ask every module. One that fails reports UNKNOWN for its area, which blocks
 * that area and every wider gate, so a fault can never read as "all clear".
 */
export async function collectFacts<Context>(
  providers: FactProvider<Context>[],
  context: Context,
  onError: (area: LifecycleArea, error: unknown) => void = () => {},
): Promise<RequirementFact[]> {
  const loaded = await Promise.all(
    providers.map(async (provider): Promise<RequirementFact[]> => {
      try {
        return await provider.load(context);
      } catch (error) {
        onError(provider.area, error);
        return [
          {
            key: `${provider.area.toLowerCase()}:unavailable`,
            area: provider.area,
            label: provider.label,
            state: "UNKNOWN",
            reason: "This could not be checked just now.",
            gates: ["COMMENCE", "AREA", "FINAL_COMPLETION", "FINAL_CLEARANCE"],
            waitingOn: null,
            href: null,
          },
        ];
      }
    }),
  );
  const facts = loaded.flat();
  const seen = new Set<string>();
  for (const fact of facts) {
    if (seen.has(fact.key)) throw new Error(`Two modules report the same requirement: ${fact.key}`);
    seen.add(fact.key);
  }
  return facts;
}
