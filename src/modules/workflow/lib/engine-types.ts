/**
 * Workflow (approval) engine — shared types.
 *
 * Pure: no Prisma / Node imports, so routing, authority and escalation rules
 * can be unit-tested and reused by any consumer (leave first; profile
 * changes, intake, desk and contracts later).
 */

export const WORKFLOW_STEP_ACTIONS = ["APPROVE", "ACKNOWLEDGE"] as const;
export type WorkflowStepAction = (typeof WORKFLOW_STEP_ACTIONS)[number];

export const WORKFLOW_ASSIGNEE_RULES = [
  "REPORTING_LINE",
  "HIGHER_REPORTING_LINE",
  "NAMED_POSITION",
  "CAPABILITY_POOL",
] as const;
export type WorkflowAssigneeRule = (typeof WORKFLOW_ASSIGNEE_RULES)[number];

export const WORKFLOW_ROUTE_SOURCES = [
  "PERSON_OVERRIDE",
  "POSITION_CHAIN",
  "DEPARTMENT_HEAD",
  "HR_FALLBACK",
  "NAMED_POSITION",
  "CAPABILITY_POOL",
] as const;
export type WorkflowRouteSource = (typeof WORKFLOW_ROUTE_SOURCES)[number];

export type WorkflowDelegationKind = "DELEGATION" | "ALTERNATE";

/** One step of an engine definition. */
export type WorkflowDefinitionStepSpec = {
  sequence: number;
  action: WorkflowStepAction;
  assigneeRule: WorkflowAssigneeRule;
  positionId: string | null;
  capabilityCode: string | null;
  label: string | null;
  reminderAfterHours?: number | null;
  escalateAfterHours?: number | null;
};

export type WorkflowDefinitionSpec = {
  workflowKey: string;
  name: string;
  sourceType: string;
  sourceKey: string;
  category: string;
  kind: WorkflowStepAction;
  steps: WorkflowDefinitionStepSpec[];
};

// ---------------------------------------------------------------------------
// Directory snapshot (input to the pure resolver)
// ---------------------------------------------------------------------------

export type DirectoryCandidate = {
  employeeId: string;
  employeeName: string;
  employmentStatus: string | null;
  workforceCategory: string | null;
  isActing: boolean;
  /** Linked user, only when that user account is active. */
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
};

export type DirectorySeat = {
  positionId: string;
  positionTitle: string;
  reportsToPositionId: string | null;
  chartGroup: string | null;
  headOfDepartmentPositionId: string | null;
  /** Ordered: current assignments (acting first, newest first), then
   *  employees whose cached positionId is this seat. */
  candidates: DirectoryCandidate[];
};

export type DirectorySubject = {
  employeeId: string;
  employeeName: string;
  workforceCategory: string | null;
  userId: string | null;
  /** Current assignment's position, else Employee.positionId. */
  positionId: string | null;
  /** EmployeeAssignment.reportsToPositionId override (position-level). */
  assignmentReportsToPositionId: string | null;
};

export type DirectoryUser = {
  userId: string;
  name: string;
  email: string | null;
  employeeId: string | null;
  workforceCategory: string | null;
  employmentStatus: string | null;
  isActive: boolean;
};

export type DirectoryPersonOverride = {
  id: string;
  approverUserId: string;
  workflowKey: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  revokedAt: Date | null;
};

export type DirectoryDelegation = {
  id: string;
  kind: WorkflowDelegationKind;
  fromUserId: string;
  toUserId: string;
  workflowKey: string | null;
  startsOn: Date;
  endsOn: Date | null;
  revokedAt: Date | null;
};

export type RoutingDirectory = {
  workflowKey: string;
  /** Routing date (usually today). Delegations/overrides are dated. */
  asOf: Date;
  subject: DirectorySubject;
  seatsById: Map<string, DirectorySeat>;
  usersById: Map<string, DirectoryUser>;
  personOverrides: DirectoryPersonOverride[];
  /** The subject's own backup approver (used while their usual approver is away). */
  subjectBackupUserId?: string | null;
  delegations: DirectoryDelegation[];
  /** capability code → active user ids holding it. */
  capabilityHolders: Map<string, string[]>;
  /** Users who are away on `asOf` (e.g. approved leave): alternates apply. */
  unavailableUserIds: Set<string>;
  /** Capability that defines the HR pool fallback (default leave.manage). */
  hrCapabilityCode: string;
};

// ---------------------------------------------------------------------------
// Resolved route
// ---------------------------------------------------------------------------

export type ResolvedAssignee = {
  userId: string;
  employeeId: string | null;
  positionId: string | null;
  positionTitle: string | null;
  name: string | null;
  email: string | null;
};

export type ResolvedRouteStep = {
  sequence: number;
  action: WorkflowStepAction;
  assigneeRule: WorkflowAssigneeRule;
  label: string | null;
  routeSource: WorkflowRouteSource;
  /** Null for a capability pool. */
  assignee: ResolvedAssignee | null;
  capabilityCode: string | null;
  /** Route's choice before a delegation / alternate applied. */
  originalAssigneeUserId: string | null;
  delegationId: string | null;
  delegationKind: WorkflowDelegationKind | null;
  /** Human-readable notes (e.g. "skipped vacant seat", "board seat skipped"). */
  notes: string[];
  reminderAfterHours: number | null;
  escalateAfterHours: number | null;
};

export type RouteResolution =
  | { ok: true; steps: ResolvedRouteStep[] }
  | {
      ok: false;
      message: string;
      failedSequence: number;
      steps: ResolvedRouteStep[];
    };
