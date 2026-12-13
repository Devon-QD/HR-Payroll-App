import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { hasLeft, METHOD_LABEL, onboardingStanding, parseStanding, REGISTRATION_METHODS } from "@/src/modules/hr/lib/registration";

/** How someone was added and what HR says about their onboarding. */
export async function getOnboardingStanding(organizationId: string, employeeId: string) {
  // board-allowed: the page has already sent Board members elsewhere.
  const person = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: { employmentStatus: true, registration: true, onboardingCases: { select: { status: true, completedAt: true } } },
  });
  if (!person) return null;
  const { registration: r } = person;
  const names = await userNames([r?.standingByUserId ?? null]);
  const method = REGISTRATION_METHODS.find((m) => m === r?.method);
  return {
    ...onboardingStanding({ cases: person.onboardingCases, standing: r?.standing, standingAt: r?.standingAt ?? null }),
    open: person.onboardingCases.some((c) => c.status === "OPEN" || c.status === "READY"),
    left: hasLeft(person.employmentStatus),
    standing: parseStanding(r?.standing) ?? "",
    note: r?.standingNote ?? "",
    by: r?.standingByUserId ? (names.get(r.standingByUserId) ?? null) : null,
    at: r?.standingAt?.toISOString() ?? null,
    added: method ? METHOD_LABEL[method] : null,
  };
}
export type OnboardingStandingView = NonNullable<Awaited<ReturnType<typeof getOnboardingStanding>>>;
