import type { OffboardingCaseReason } from "@/generated/prisma/client";

export const EXIT_REASONS = [
  { value: "RESIGNATION", label: "Resignation" },
  { value: "RETIREMENT", label: "Retirement" },
  { value: "END_OF_CONTRACT", label: "End of contract" },
  { value: "TERMINATION", label: "Termination" },
  { value: "REDUNDANCY", label: "Redundancy" },
  { value: "TRANSFER", label: "Transfer" },
  { value: "DEATH_IN_SERVICE", label: "Death in service" },
  { value: "OTHER", label: "Other" },
] as const satisfies readonly { value: OffboardingCaseReason; label: string }[];

export const isExitReason = (value: string): value is OffboardingCaseReason => EXIT_REASONS.some((r) => r.value === value);
