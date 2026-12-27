import type { Prisma, WorkflowTask } from "@/generated/prisma/client";
import type { ConditionTest, Facts } from "@/src/modules/governance/lib/model";
import { absenceNoticeSubject } from "@/src/modules/governance/services/absence-notice-subject";
import { leaveChangeSubject } from "@/src/modules/governance/services/leave-change-subject";
import { leaveSubject } from "@/src/modules/governance/services/leave-subject";
import { inventoryRequestSubject } from "@/src/modules/inventory/services/request-subject";
import { sickDecisionSubject } from "@/src/modules/hr/services/sick-decision-subject";

export type Tx = Prisma.TransactionClient;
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
  /** "Ana One · 4 Jan 2027 to 8 Jan 2027 · 5 days" */
  detail: string;
  employeeName: string;
  employeeUserId: string | null;
  actionUrl: string;
  moduleKey: string;
  /** False once the request was settled some other way. */
  open: boolean;
};

export type EmployeeMessage = { title: string; message: string; severity: "SUCCESS" | "INFORMATION" | "WARNING"; emailSubject?: string };

/** What a module provides so its requests can run on the engine. */
export interface WorkflowSubject {
  subjectType: string;
  /** Permission that may reassign its requests by hand. */
  manageCapability: string;
  load(tx: Tx, id: string): Promise<SubjectInfo | null>;
  /** Facts that take counting, only for the tests this workflow makes. Worked out once, when it starts. */
  measure?(tx: Tx, id: string, tests: readonly ConditionTest[]): Promise<Facts>;
  /** Refuse a final approval for a business reason. Null = fine. */
  beforeFinal?(tx: Tx, id: string, info: SubjectInfo): Promise<string | null>;
  /** Business effect of the outcome, in the engine's own transaction. */
  apply(tx: Tx, id: string, input: { outcome: WorkflowOutcome; actorUserId: string | null; comment: string | null; now: Date }): Promise<EmployeeMessage>;
  /** Keep any read-only copy of the tasks in step. */
  project?(tx: Tx, id: string, tasks: WorkflowTask[]): Promise<void>;
}

const SUBJECTS: Record<string, WorkflowSubject> = { [leaveSubject.subjectType]: leaveSubject, [leaveChangeSubject.subjectType]: leaveChangeSubject, [absenceNoticeSubject.subjectType]: absenceNoticeSubject, [inventoryRequestSubject.subjectType]: inventoryRequestSubject, [sickDecisionSubject.subjectType]: sickDecisionSubject };

export function workflowSubject(subjectType: string): WorkflowSubject {
  const subject = SUBJECTS[subjectType];
  if (!subject) throw new Error(`No workflow subject for ${subjectType}.`);
  return subject;
}
