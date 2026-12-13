import type {
  LifecycleTaskCode,
  OffboardingCaseReason,
  OnboardingCaseType,
} from "@/generated/prisma/client";
import type { TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

export type LifecycleTemplateTaskSpec = {
  /** Null for a task the organisation wrote itself. */
  code: LifecycleTaskCode | null;
  label: string;
  sortOrder: number;
  mandatory?: boolean;
} & Partial<
  Pick<
    TemplateTaskInput,
    | "instructions"
    | "requirementKeys"
    | "dependsOn"
    | "needsCheck"
    | "waivable"
    | "ownerId"
    | "dueOffsetDays"
  >
> & {
    taskKey?: string | null;
    neededBy?: string | null;
    ownerKind?: string | null;
    dueAnchor?: string | null;
    /** As stored; read with `tasksFor`. */
    onlyWhen?: unknown;
  };

export type LifecycleTemplateCandidate = {
  version?: number;
  id: string;
  code: string;
  isDefault: boolean;
  matchCaseType: OnboardingCaseType | null;
  matchReasonCode: OffboardingCaseReason | null;
  tasks: LifecycleTemplateTaskSpec[];
};

/** Hardcoded fallback when no org templates exist (pre-seed / empty pack). */
export const FALLBACK_ONBOARDING_TASKS: LifecycleTemplateTaskSpec[] = [
  {
    code: "CREATE_DRAFT_CONTRACT",
    label: "Create draft employment contract",
    sortOrder: 10,
  },
  {
    code: "SEED_FILE_CHECKLIST",
    label: "Seed employee file checklist",
    sortOrder: 20,
  },
  {
    code: "ISSUE_ASSUMPTION_OF_DUTY",
    label: "Issue assumption of duty letter",
    sortOrder: 30,
  },
  {
    code: "COMPLETE_REQUIRED_DOCS",
    label: "Complete required employee-file documents",
    sortOrder: 40,
  },
  {
    code: "ACTIVATE_CONTRACT",
    label: "Activate employment contract",
    sortOrder: 50,
  },
  {
    code: "PAYROLL_READINESS",
    label: "Confirm payroll readiness",
    sortOrder: 60,
  },
  {
    code: "ASSIGN_EQUIPMENT",
    label: "Assign equipment / assets",
    sortOrder: 70,
  },
];

/** Hardcoded fallback when no org templates exist (pre-seed / empty pack). */
export const FALLBACK_OFFBOARDING_TASKS: LifecycleTemplateTaskSpec[] = [
  {
    code: "CLOSE_CONTRACT",
    label: "Close current employment contract",
    sortOrder: 10,
  },
  {
    code: "FREEZE_EMPLOYEE_FILE",
    label: "Freeze employee file",
    sortOrder: 20,
  },
  {
    code: "RETURN_ASSETS",
    label: "Return assigned assets",
    sortOrder: 25,
  },
  {
    code: "FINAL_PAY_CHECK",
    label: "Confirm final pay / gratuity check",
    sortOrder: 30,
  },
  {
    code: "REVOKE_ACCESS",
    label: "Revoke system access",
    sortOrder: 40,
  },
];

function normalizeTasks(
  tasks: LifecycleTemplateTaskSpec[],
): LifecycleTemplateTaskSpec[] {
  return [...tasks]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((task) => ({
      ...task,
      mandatory: task.mandatory ?? true,
    }));
}

/** matchCaseType → isDefault → none (the fallback list is used). */
export function pickOnboardingTemplate(
  templates: LifecycleTemplateCandidate[],
  caseType: OnboardingCaseType,
): LifecycleTemplateCandidate | null {
  return (
    templates.find((row) => row.matchCaseType === caseType) ??
    templates.find((row) => row.isDefault) ??
    null
  );
}

/** matchReasonCode → isDefault → none (the fallback list is used). */
export function pickOffboardingTemplate(
  templates: LifecycleTemplateCandidate[],
  reasonCode: OffboardingCaseReason | null | undefined,
): LifecycleTemplateCandidate | null {
  return (
    (reasonCode
      ? templates.find((row) => row.matchReasonCode === reasonCode)
      : null) ??
    templates.find((row) => row.isDefault) ??
    null
  );
}

export function resolveOnboardingTemplateTasks(
  templates: LifecycleTemplateCandidate[],
  caseType: OnboardingCaseType,
): LifecycleTemplateTaskSpec[] {
  const matched = pickOnboardingTemplate(templates, caseType);
  return normalizeTasks(
    matched?.tasks.length ? matched.tasks : FALLBACK_ONBOARDING_TASKS,
  );
}

export function resolveOffboardingTemplateTasks(
  templates: LifecycleTemplateCandidate[],
  reasonCode: OffboardingCaseReason | null | undefined,
): LifecycleTemplateTaskSpec[] {
  const matched = pickOffboardingTemplate(templates, reasonCode);
  return normalizeTasks(
    matched?.tasks.length ? matched.tasks : FALLBACK_OFFBOARDING_TASKS,
  );
}
