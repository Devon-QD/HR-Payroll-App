export type EmployeeTimelineLinkMode = "people" | "self";

export type EmployeeTimelineLinks = {
  profile: string;
  contracts: string;
  contract: (contractId: string) => string;
  leave: (leaveId: string) => string;
  assets: string;
  documents: string;
  /** Null when ESS has no lifecycle workspace. */
  onboarding: string | null;
  /** Null when ESS has no lifecycle workspace (no offboarding CTA). */
  offboarding: string | null;
};

/**
 * Resolve deep links for timeline activity / span markers.
 * Self-service uses `/me/*` (and shared leave detail) — never HR offboarding.
 */
export function resolveEmployeeTimelineLinks(
  employeeId: string,
  mode: EmployeeTimelineLinkMode = "people",
): EmployeeTimelineLinks {
  if (mode === "self") {
    return {
      profile: "/me",
      contracts: "/me/contracts",
      contract: () => "/me/contracts",
      leave: (leaveId) => `/people/leave/${leaveId}`,
      assets: "/me/assets",
      documents: "/me/documents",
      onboarding: null,
      offboarding: null,
    };
  }

  const base = `/people/employees/${employeeId}`;
  return {
    profile: base,
    contracts: `${base}/contracts`,
    contract: (contractId) => `${base}/contracts/${contractId}`,
    leave: (leaveId) => `/people/leave/${leaveId}`,
    assets: `${base}/assets`,
    documents: `${base}/documents`,
    onboarding: `${base}/lifecycle#onboarding`,
    offboarding: `${base}/lifecycle#offboarding`,
  };
}
