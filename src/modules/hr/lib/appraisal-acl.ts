import { PerformanceAppraisalStatus } from "@/generated/prisma/client";

export type AppraisalAclActor = {
  userId: string;
  employeeId: string | null;
  can: (...permissions: string[]) => boolean;
};

const EMPLOYEE_SUBMIT_STATUSES = new Set<string>([
  PerformanceAppraisalStatus.DRAFT,
  PerformanceAppraisalStatus.IN_PROGRESS,
]);

/**
 * Employee self-service may submit their own appraisal while draft/in progress.
 * HR (`people.manage`) may also submit on behalf.
 */
export function canSubmitPerformanceAppraisal(input: {
  actor: AppraisalAclActor;
  appraisalEmployeeId: string;
  status: string;
}): boolean {
  if (!EMPLOYEE_SUBMIT_STATUSES.has(input.status)) {
    return false;
  }

  if (input.actor.can("people.manage")) {
    return true;
  }

  return (
    input.actor.can("people.profile.view_own") &&
    input.actor.employeeId != null &&
    input.actor.employeeId === input.appraisalEmployeeId
  );
}

/**
 * Employee self-service may acknowledge after supervisor review.
 * HR (`people.manage`) may record acknowledgement on behalf.
 */
export function canAcknowledgePerformanceAppraisal(input: {
  actor: AppraisalAclActor;
  appraisalEmployeeId: string;
  status: string;
}): boolean {
  if (input.status !== PerformanceAppraisalStatus.SUPERVISOR_REVIEWED) {
    return false;
  }

  if (input.actor.can("people.manage")) {
    return true;
  }

  return (
    input.actor.can("people.profile.view_own") &&
    input.actor.employeeId != null &&
    input.actor.employeeId === input.appraisalEmployeeId
  );
}

/** Supervisor review remains an HR / people.manage action. */
export function canReviewPerformanceAppraisal(input: {
  actor: AppraisalAclActor;
  status: string;
}): boolean {
  return (
    input.actor.can("people.manage") &&
    input.status === PerformanceAppraisalStatus.SUBMITTED
  );
}

/** Complete remains HR-only. */
export function canCompletePerformanceAppraisal(input: {
  actor: AppraisalAclActor;
  status: string;
}): boolean {
  return (
    input.actor.can("people.manage") &&
    input.status === PerformanceAppraisalStatus.EMPLOYEE_ACKNOWLEDGED
  );
}

/** Cancel remains HR-only. */
export function canCancelPerformanceAppraisal(input: {
  actor: AppraisalAclActor;
  status: string;
}): boolean {
  if (!input.actor.can("people.manage")) {
    return false;
  }

  return (
    input.status === PerformanceAppraisalStatus.DRAFT ||
    input.status === PerformanceAppraisalStatus.IN_PROGRESS ||
    input.status === PerformanceAppraisalStatus.SUBMITTED
  );
}
