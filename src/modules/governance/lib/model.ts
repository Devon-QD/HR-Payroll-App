/**
 * Governance engine — shared types. Pure: no Prisma or Node imports, so the
 * simulator, matrix, chart and live decisions all use the same code.
 * Rules and precedence are described in docs/governance/ARCHITECTURE.md.
 */

// ---------------------------------------------------------------- workflow

export const HUMAN_ACTIONS = ["APPROVE", "RECOMMEND", "REVIEW", "ACKNOWLEDGE", "VERIFY", "CERTIFY", "CONSULT", "PROCESS", "SELF_ASSESS", "EVALUATE", "MODERATE", "RESPOND", "PLAN", "RECORD"] as const;
export type HumanAction = (typeof HUMAN_ACTIONS)[number];
export const STAGE_ACTIONS = [...HUMAN_ACTIONS, "NOTIFY"] as const;
export type StageAction = (typeof STAGE_ACTIONS)[number];

export const ACTION_LABEL: Record<StageAction, string> = {
  APPROVE: "Approve",
  RECOMMEND: "Recommend",
  REVIEW: "Review",
  ACKNOWLEDGE: "Acknowledge",
  VERIFY: "Verify",
  CERTIFY: "Certify",
  CONSULT: "Give advice",
  PROCESS: "Process",
  SELF_ASSESS: "Self-assessment",
  EVALUATE: "Evaluate",
  MODERATE: "Moderate",
  RESPOND: "Respond",
  PLAN: "Plan development",
  RECORD: "Complete the record",
  NOTIFY: "Notify",
};

export const ACTION_PAST: Record<StageAction | "REJECT" | "RETURN" | "SEND_BACK", string> = {
  APPROVE: "Approved",
  RECOMMEND: "Recommended",
  REVIEW: "Reviewed",
  ACKNOWLEDGE: "Acknowledged",
  VERIFY: "Verified",
  CERTIFY: "Certified",
  CONSULT: "Advice given",
  PROCESS: "Processed",
  SELF_ASSESS: "Self-assessment completed",
  EVALUATE: "Evaluated",
  MODERATE: "Moderated",
  RESPOND: "Response given",
  PLAN: "Development plan completed",
  RECORD: "Record completed",
  NOTIFY: "Notified",
  REJECT: "Rejected",
  RETURN: "Returned for correction",
  SEND_BACK: "Sent back",
};

export function isHumanAction(action: StageAction): action is HumanAction {
  return action !== "NOTIFY";
}

/** Only these may end a request with a refusal. The others can return it. */
export const REJECTING_ACTIONS: ReadonlySet<StageAction> = new Set(["APPROVE", "CERTIFY"]);

/** The ways an officer may answer a stage, besides doing it. */
export const mayReject = (action: string) => REJECTING_ACTIONS.has(action as StageAction);
/** The employee doing their own part can only do it, or withdraw the request. */
export const mayReturn = (selector: StageSelector | undefined) => selector?.kind !== "SUBJECT";

/** What the employee the request is about may do on it. Never an approval. */
export const SUBJECT_ACTIONS: ReadonlySet<StageAction> = new Set(["SELF_ASSESS", "RESPOND", "ACKNOWLEDGE"]);
/** Only the employee can do these. */
export const ONLY_SUBJECT_ACTIONS: ReadonlySet<StageAction> = new Set(["SELF_ASSESS", "RESPOND"]);

export type Fact = string | number | boolean | null;
export type Facts = Record<string, Fact>;

export const CONDITION_OPERATORS = ["eq", "ne", "gt", "gte", "lt", "lte", "between", "in", "notIn"] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];
/** `value`: [lowest, highest] for "between" (both count), a list for "in" and "notIn". `months`: how far back a counted fact looks; absent = this leave year. */
export type ConditionTest = { field: string; op: ConditionOperator; value: Fact | Fact[]; months?: number };
/** `groups` are conditions in brackets, judged on their own and then matched like one more test. */
export type Condition = { match: "ALL" | "ANY"; tests: ConditionTest[]; groups?: Condition[] };

export type StageSelector =
  /** The officer for a relationship. contextCode null = the request's own type. Level 2 = that officer's own officer. */
  | { kind: "RELATIONSHIP"; contextCode: string | null; level: number }
  | { kind: "DEPARTMENT_HEAD" }
  /** Everyone on the employee's line above their officer and below whoever approves. Only for telling people. */
  | { kind: "BETWEEN" }
  /** The last person on the employee's line below the top of the organisation. */
  | { kind: "SENIOR" }
  | { kind: "POSITION"; positionId: string }
  | { kind: "EMPLOYEE"; employeeId: string }
  | { kind: "USER"; userId: string }
  | { kind: "GROUP"; groupId: string }
  /** Anyone holding a permission: one shared task. */
  | { kind: "CAPABILITY"; capabilityCode: string }
  /** Up the relationship until someone holds a signing authority for this. */
  | { kind: "AUTHORITY"; contextCode: string | null }
  /** The first usable seat in this order. */
  | { kind: "CHAIN"; positionIds: string[] }
  /** The employee the request is about. Only for SUBJECT_ACTIONS. */
  | { kind: "SUBJECT" };
export type SelectorKind = StageSelector["kind"];

export const FALLBACK_STEPS = ["PRIMARY", "TEMPORARY", "ALTERNATE", "EQUIVALENT", "SUPERIOR"] as const;
export type FallbackStep = (typeof FALLBACK_STEPS)[number];

export type Stage = {
  key: string;
  name: string;
  action: StageAction;
  /** Ignored for NOTIFY stages. */
  selector: StageSelector;
  /** How many of several officers must act. */
  decision: { mode: "ANY" | "ALL" | "MINIMUM"; count?: number };
  /** False: passed over when nobody can act. True: the request is held. */
  mandatory: boolean;
  /** Needs a person who has no other part in this request. */
  independent: boolean;
  condition: Condition | null;
  /** Null = the organisation's order. */
  fallback: FallbackStep[] | null;
  reminderAfterHours: number | null;
  escalateAfterHours: number | null;
  /** Also tell the employee when this stage is done. */
  notifyEmployee: boolean;
  // Absent on workflows published before these existed: nothing extra happens.
  /** Earlier stages the officer may send the request back to. */
  sendBackTo?: string[];
  /** A note has to be written before this stage can be completed. */
  needsNote?: boolean;
  /** A supporting document has to be on the request first. */
  needsDocument?: boolean;
  /** Notes are for the officers. A rejection or return still gives the employee its reason. */
  privateNotes?: boolean;
  /** Who else is told when this stage is done. They get no part in it. */
  alsoTell?: StageSelector[];
  /** It stays with the usual officer while they are away on leave. Nobody covers it. */
  waitForOfficer?: boolean;
};

export const START = "start";
export const END = "end";

export type Transition = { from: string; to: string; condition: Condition | null; /** Taken when no conditional transition from the same stage is. */ otherwise: boolean };
export type WorkflowGraph = { version: 1; stages: Stage[]; transitions: Transition[] };

export type StageStatus = "WAITING" | "ACTIVE" | "DONE" | "SKIPPED" | "DEAD";
export type EdgeStatus = "OPEN" | "TAKEN" | "DEAD";
export type GraphState = { stages: Record<string, StageStatus>; edges: Record<string, EdgeStatus>; ended: boolean; /** Stages opened again: tasks up to this round belong to an earlier time through. */ since?: Record<string, number> };

// ---------------------------------------------------------------- rules

export const SCOPE_TYPES = ["EMPLOYEE", "POSITION", "PROFILE", "CLASSIFICATION", "DEPARTMENT", "LOCATION", "ORGANIZATION"] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export const SCOPE_LABEL: Record<ScopeType, string> = {
  EMPLOYEE: "This person",
  POSITION: "Position",
  PROFILE: "Employment profile",
  CLASSIFICATION: "Job classification",
  DEPARTMENT: "Department",
  LOCATION: "Location",
  ORGANIZATION: "Whole organisation",
};

export const ADMINISTRATIVE = "administrative";
/** Officers named here may never act on the employee's requests. */
export const CONFLICT_OF_INTEREST = "conflict_of_interest";

export type ContextType = { code: string; name: string; parentCode: string | null; /** Set for one leave type, listed under its category. */ leaveType?: { id: string; isActive: boolean } };

export type Rule = {
  id: string;
  kind: "RELATIONSHIP" | "WORKFLOW";
  contextCode: string;
  scopeType: ScopeType;
  scopeId: string | null;
  targetPositionId: string | null;
  targetUserId: string | null;
  templateId: string | null;
  isMandatory: boolean;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  endedAt: Date | null;
  reason?: string | null;
};

// ---------------------------------------------------------------- organisation snapshot

export type SnapshotPosition = {
  id: string;
  title: string;
  code: string | null;
  departmentId: string;
  reportsToPositionId: string | null;
  headPositionId: string | null;
  classificationId: string | null;
  managementLevel: number | null;
  locationId: string | null;
  isGovernance: boolean;
  isActive: boolean;
  /** Employees in the seat: acting first, then newest. */
  holderIds: string[];
};

export type SnapshotEmployee = {
  id: string;
  name: string;
  number: string;
  status: string;
  isBoard: boolean;
  userId: string | null;
  positionId: string | null;
  departmentId: string | null;
  /** This person's own line, when it differs from the seat's. */
  reportsToPositionId: string | null;
  isActing: boolean;
  secondaryPositionIds: string[];
  /** The extra seats held only as an acting appointment. They sign nothing without an ACTING authority. */
  actingPositionIds: string[];
  employmentType: string | null;
  /** The employment profile they are under that day. */
  profileId?: string | null;
};

export type SnapshotUser = { id: string; name: string; email: string | null; isActive: boolean; employeeId: string | null };
export type SnapshotNode = { id: string; name: string; parentId: string | null; managerPositionId?: string | null };
export type Absence = { employeeId: string; from: Date; to: Date; requestId: string | null };

/** Someone acting in a position beside their own, now or on approved later days. */
export type ActingAppointment = { id: string; employeeId: string; positionId: string; from: Date; to: Date | null };

export type Authority = {
  id: string;
  reference: string;
  name: string;
  /** ACTING: `holderId` is the acting appointment, and its dates apply too. */
  holderType: "POSITION" | "USER" | "GROUP" | "ACTING";
  holderId: string;
  actions: string[];
  requestTypes: string[];
  scopeType: string;
  scopeId: string | null;
  maxDays: number | null;
  maxAmount: number | null;
  canDelegate: boolean;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  revokedAt: Date | null;
};

/** A temporary signing authority (DELEGATION) or standing alternate (ALTERNATE). */
export type Coverage = {
  id: string;
  kind: "DELEGATION" | "ALTERNATE";
  reference: string | null;
  fromUserId: string;
  toUserId: string;
  workflowKey: string | null;
  actions: string[];
  requestTypes: string[];
  scopeType: string | null;
  scopeId: string | null;
  maxDays: number | null;
  maxAmount: number | null;
  sourceAuthorityId: string | null;
  allowSubdelegation: boolean;
  parentDelegationId: string | null;
  startsOn: Date;
  endsOn: Date | null;
  revokedAt: Date | null;
  reason: string | null;
};

export type Group = { id: string; name: string; isActive: boolean; members: { positionId: string | null; userId: string | null; from: Date; to: Date | null; endedAt: Date | null }[] };

export const DUPLICATE_POLICIES = ["CONSOLIDATE", "SEPARATE", "DIFFERENT_OFFICER", "HOLD"] as const;
export type DuplicatePolicy = (typeof DUPLICATE_POLICIES)[number];
export const PENDING_POLICIES = ["RETAIN", "RECALCULATE", "MANUAL"] as const;
export type PendingPolicy = (typeof PENDING_POLICIES)[number];

export type GovernancePolicy = {
  /** On: being on the route is not enough, the officer needs a signing authority. */
  requireExplicitAuthority: boolean;
  /** Off: a superior reached by escalation needs a signing authority too. */
  superiorsHoldAuthority: boolean;
  fallback: FallbackStep[];
  duplicateOfficer: DuplicatePolicy;
  pendingOnChange: PendingPolicy;
  /** Give a moved request back when the first officer returns. */
  returnToPrimary: boolean;
  /** An officer's vacation cannot get its last approval while signing work is uncovered. */
  coverageBeforeFinalApproval: boolean;
  /** Most people away at once in a department. Null = no limit. */
  maxSimultaneousAbsences: number | null;
  /** Refuse (rather than warn) when staffing limits are broken. */
  enforceStaffing: boolean;
  /** A second person approves changes to who a position reports to. */
  approveReportingChanges: boolean;
  /** A second person checks a workflow before it is published. */
  approveWorkflowChanges: boolean;
  /**
   * Who decides for someone with nobody above them: an account, or MANAGERS
   * for anyone who manages that kind of request. Null = the request is held.
   */
  topDecider: string | null;
};
export const TOP_MANAGERS = "MANAGERS";

export const DEFAULT_POLICY: GovernancePolicy = {
  requireExplicitAuthority: false,
  superiorsHoldAuthority: true,
  fallback: [...FALLBACK_STEPS],
  duplicateOfficer: "CONSOLIDATE",
  pendingOnChange: "RECALCULATE",
  returnToPrimary: true,
  coverageBeforeFinalApproval: false,
  maxSimultaneousAbsences: null,
  enforceStaffing: false,
  approveReportingChanges: false,
  approveWorkflowChanges: false,
  topDecider: null,
};

export type OrgSnapshot = {
  organizationId: string;
  positions: Map<string, SnapshotPosition>;
  employees: Map<string, SnapshotEmployee>;
  /** Employment profiles, for routes set for everybody under one. */
  profiles: Map<string, { id: string; name: string; isArchived: boolean }>;
  users: Map<string, SnapshotUser>;
  departments: Map<string, SnapshotNode>;
  locations: Map<string, SnapshotNode>;
  contexts: Map<string, ContextType>;
  rules: Rule[];
  authorities: Authority[];
  coverages: Coverage[];
  groups: Map<string, Group>;
  /** Existing per-person settings, read in place. */
  personOverrides: { employeeId: string; userId: string; workflowKey: string | null; from: Date; to: Date | null }[];
  backups: Map<string, string>;
  absences: Absence[];
  capabilityHolders: Map<string, string[]>;
  policy: GovernancePolicy;
  acting: ActingAppointment[];
};

/** One request being routed. */
export type RequestContext = {
  requestType: string;
  subjectEmployeeId: string;
  /** Set when the request concerns an extra seat. */
  positionId?: string | null;
  initiatorUserId?: string | null;
  days: number | null;
  amount: number | null;
  facts: Facts;
  /** The day availability and authority are judged on. */
  asOf: Date;
  /** Whoever already supervises this one. They stay its officer when the reporting line changes. */
  namedOfficerUserId?: string | null;
  /** People who may take no part, such as those who decided what is now appealed. */
  excludedUserIds?: string[];
  /** Set for a stage that waits for its officer. */
  ignoreAway?: boolean;
};

// ---------------------------------------------------------------- dates

export function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}
export function dayFrom(n: number): Date {
  return new Date(n * 86_400_000);
}
/** Whole days, both ends included. */
export function inDates(at: Date, from: Date, to: Date | null): boolean {
  const day = dayNumber(at);
  return day >= dayNumber(from) && (to == null || day <= dayNumber(to));
}
