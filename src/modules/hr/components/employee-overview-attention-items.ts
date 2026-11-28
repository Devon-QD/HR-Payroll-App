import type { MissingDocSuggestion } from "@/src/modules/hr/lib/compliance-packs";
import type { ProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";

export type EmployeeOverviewAttentionItem = {
  key: string;
  label: string;
  detail?: string;
  href: string;
};

type FileCompletenessSummary = {
  completeCount: number;
  totalCount: number;
  isComplete: boolean;
  missingLabels?: string[];
};

type LifecycleSummary = {
  onboardingOpen: number;
  offboardingOpen: number;
};

function suggestionHref(
  employeeId: string,
  suggestion: MissingDocSuggestion,
): string {
  const base = `/people/employees/${employeeId}`;
  switch (suggestion.code) {
    case "ACTIVE_CONTRACT":
      return `${base}/contracts`;
    case "OPEN_REQUESTS":
      return `${base}/documents#checklist`;
    case "CHECKLIST":
    case "JURISDICTION_HINT":
      return `${base}/documents`;
    default:
      return `${base}/documents`;
  }
}

/**
 * Build linked attention rows for the Overview band. Returns [] when quiet.
 */
export function buildEmployeeOverviewAttentionItems(input: {
  employeeId: string;
  fileCompleteness?: FileCompletenessSummary | null;
  probation?: ProbationStatus | null;
  lifecycle?: LifecycleSummary | null;
  suggestions?: MissingDocSuggestion[];
  documentsHref: string;
  contractHref: string | null;
}): EmployeeOverviewAttentionItem[] {
  const items: EmployeeOverviewAttentionItem[] = [];
  const { employeeId } = input;

  if (
    input.fileCompleteness &&
    !input.fileCompleteness.isComplete
  ) {
    const missing = input.fileCompleteness.missingLabels ?? [];
    const missingSummary =
      missing.length > 0
        ? missing.slice(0, 2).join(", ") +
          (missing.length > 2 ? ` (+${missing.length - 2} more)` : "")
        : null;
    items.push({
      key: "file-incomplete",
      label: "Employee file incomplete",
      detail: `${input.fileCompleteness.completeCount} of ${input.fileCompleteness.totalCount} complete${
        missingSummary ? ` — missing: ${missingSummary}` : ""
      }`,
      href: input.documentsHref,
    });
  }

  if (
    input.probation &&
    (input.probation.phase === "active" ||
      input.probation.phase === "upcoming") &&
    input.probation.label
  ) {
    items.push({
      key: "probation",
      label: input.probation.label,
      detail: "Review probation on the current contract",
      href: input.contractHref ?? `#employment`,
    });
  }

  if (input.lifecycle) {
    if (input.lifecycle.onboardingOpen > 0) {
      items.push({
        key: "onboarding",
        label: `${input.lifecycle.onboardingOpen} open onboarding case${
          input.lifecycle.onboardingOpen === 1 ? "" : "s"
        }`,
        detail: "Continue lifecycle tasks",
        href: employeeLifecycleHref(employeeId, "onboarding"),
      });
    }
    if (input.lifecycle.offboardingOpen > 0) {
      items.push({
        key: "offboarding",
        label: `${input.lifecycle.offboardingOpen} open offboarding case${
          input.lifecycle.offboardingOpen === 1 ? "" : "s"
        }`,
        detail: "Continue exit checklist",
        href: employeeLifecycleHref(employeeId, "offboarding"),
      });
    }
  }

  for (const suggestion of (input.suggestions ?? []).slice(0, 6)) {
    // File incompleteness already covered checklist gaps at a summary level.
    if (
      suggestion.code === "CHECKLIST" &&
      input.fileCompleteness &&
      !input.fileCompleteness.isComplete
    ) {
      continue;
    }
    items.push({
      key: `suggest-${suggestion.code}-${suggestion.label}`,
      label: suggestion.label,
      detail: suggestion.reason,
      href: suggestionHref(employeeId, suggestion),
    });
  }

  return items;
}

export function attentionItemCountLabel(count: number): string {
  return count === 1 ? "1 item" : `${count} items`;
}
