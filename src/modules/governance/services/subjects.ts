import type { Prisma, WorkflowTask } from "@/generated/prisma/client";
import type { ConditionTest, Facts, Stage, WorkflowGraph } from "@/src/modules/governance/lib/model";
import { absenceNoticeSubject } from "@/src/modules/governance/services/absence-notice-subject";
import { leaveChangeSubject } from "@/src/modules/governance/services/leave-change-subject";
import { leaveSubject } from "@/src/modules/governance/services/leave-subject";
import { inventoryRequestSubject } from "@/src/modules/inventory/services/request-subject";
import { expenseSubject } from "@/src/modules/expenses/services/expense-subject";
import { requisitionSubject } from "@/src/modules/registry/services/requisition-subject";
import { appealSubject, appraisalSubject } from "@/src/modules/appraisals/services/appraisal-subject";
import { sickDecisionSubject } from "@/src/modules/hr/services/sick-decision-subject";

export type Tx = Prisma.TransactionClient;
/** Reading only needs a client, inside a transaction or not. */
type Db = Tx | typeof import("@/lib/prisma").prisma;
export type WorkflowOutcome = "APPROVED" | "ACKNOWLEDGED" | "NOTIFIED" | "REJECTED" | "RETURNED" | "CANCELLED";

export type SubjectInfo = {
  organizationId: string;
  requestType: string;
  subjectEmployeeId: string;
  positionId: string | null;
  /** Who raised it, when that was not the employee. */
  days: number | null;
  amount: number | null;
  facts: Facts;
  /** "Vacation leave LR-20261214-0001" */
  label: string;
  /** For people who are only told of it, when the usual words give away something private. */
  othersLabel?: string;
  /** "Ana One · 4 Jan 2027 to 8 Jan 2027 · 5 days" */
  detail: string;
  employeeName: string;
  employeeUserId: string | null;
  actionUrl: string;
  moduleKey: string;
  /** False once the request was settled some other way. */
  open: boolean;
  /** Whoever already supervises this one: the "officer for this request" from now on. */
  namedOfficerUserId?: string | null;
  /** People who may take no part in it. */
  excludedUserIds?: string[];
};

export type EmployeeMessage = { title: string; message: string; severity: "SUCCESS" | "INFORMATION" | "WARNING"; emailSubject?: string };

/** One officer finishing their part of a stage. */
export type StageWork = { stage: Stage; graph: WorkflowGraph; task: WorkflowTask; actorUserId: string; /** What the form sent. Never trusted. */ work: unknown; comment: string | null; now: Date };

/** What a module provides so its requests can run on the engine. */
export interface WorkflowSubject {
  subjectType: string;
  /** Permission that may reassign its requests by hand. */
  manageCapability: string;
  /** Those people are also told each time one is approved or recorded. */
  tellsManagers?: true;
  load(tx: Db, id: string): Promise<SubjectInfo | null>;
  /** Facts that take counting, only for the tests this workflow makes. Worked out once, when it starts. */
  measure?(tx: Tx, id: string, tests: readonly ConditionTest[]): Promise<Facts>;
  /** It cannot be rejected or returned to the employee, only sent back to an earlier stage. */
  sendBackOnly?: boolean;
  /**
   * What finishing one stage saves, in the engine's own transaction. Check
   * everything before writing: a refusal must leave nothing behind. The facts
   * returned are used by the conditions after it.
   */
  complete?(tx: Tx, id: string, input: StageWork): Promise<{ refusal: string; fields?: Record<string, string> } | { facts?: Facts }>;
  /** Stages opened again: put away what they had. */
  reopened?(tx: Tx, id: string, input: { stages: Stage[]; graph: WorkflowGraph; actorUserId: string; comment: string | null; now: Date }): Promise<Facts | void>;
  /** Refuse a final approval for a business reason. Null = fine. */
  beforeFinal?(tx: Tx, id: string, info: SubjectInfo): Promise<string | null>;
  /** Business effect of the outcome, in the engine's own transaction. */
  apply(tx: Tx, id: string, input: { outcome: WorkflowOutcome; actorUserId: string | null; comment: string | null; now: Date }): Promise<EmployeeMessage>;
  /** Keep any read-only copy of the tasks in step. */
  project?(tx: Tx, id: string, tasks: WorkflowTask[], graph: WorkflowGraph): Promise<void>;
}

const SUBJECTS: Record<string, WorkflowSubject> = { [leaveSubject.subjectType]: leaveSubject, [leaveChangeSubject.subjectType]: leaveChangeSubject, [absenceNoticeSubject.subjectType]: absenceNoticeSubject, [inventoryRequestSubject.subjectType]: inventoryRequestSubject, [sickDecisionSubject.subjectType]: sickDecisionSubject, [appraisalSubject.subjectType]: appraisalSubject, [appealSubject.subjectType]: appealSubject, [expenseSubject.subjectType]: expenseSubject, [requisitionSubject.subjectType]: requisitionSubject };

/** The kinds of request someone with these permissions may name an officer for. */
export const managedSubjectTypes = (permissions: readonly string[]): string[] => Object.values(SUBJECTS).filter((s) => permissions.includes(s.manageCapability)).map((s) => s.subjectType);

export function workflowSubject(subjectType: string): WorkflowSubject {
  const subject = SUBJECTS[subjectType];
  if (!subject) throw new Error(`No workflow subject for ${subjectType}.`);
  return subject;
}
