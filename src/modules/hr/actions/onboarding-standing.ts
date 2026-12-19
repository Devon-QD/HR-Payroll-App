"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { REQUIREMENT_CATALOGUE } from "@/src/core/lifecycle/requirement-catalogue";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { NOT_ASSESSED_LABEL, parseStanding, requirementTasks, STANDING_LABEL } from "@/src/modules/hr/lib/registration";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { openEmployeeOnboardingCase } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { reconcileCase } from "@/src/modules/hr/services/lifecycle-tasks";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";

type Result = { ok: boolean; message: string };

async function hrFor(employeeId: string) {
  const session = await requireActor("people.manage");
  if (!session.ok) return { ok: false as const, message: session.message };
  const organizationId = await getSessionOrganizationId();
  const person = organizationId
    ? await prisma.employee.findFirst({
        where: { id: String(employeeId), organizationId, deletedAt: null, AND: staffOnlyEmployeeWhere() },
        select: {
          id: true,
          registration: { select: { standing: true, standingNote: true } },
          onboardingCases: { where: { status: { in: ["OPEN", "READY"] } }, select: { id: true }, take: 1 },
          offboardingCases: { where: { status: { in: ["OPEN", "CLEARED"] } }, select: { id: true }, take: 1 },
        },
      })
    : null;
  if (!organizationId || !person) return { ok: false as const, message: "We couldn't find this person. Their record may have been deleted — refresh the page." };
  return { ok: true as const, organizationId, userId: session.actor.userId, person, audit: await getAuditRequestMetadata() };
}

function refresh(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}`, "layout");
  revalidatePath("/people/lifecycle");
}

/** HR's word on someone's onboarding. Records who said it and when; invents no dates or tasks. */
export async function setOnboardingStanding(employeeId: string, standing: string, note: string): Promise<Result> {
  const who = await hrFor(employeeId);
  if (!who.ok) return who;
  const next = parseStanding(standing);
  if (standing && !next) return { ok: false, message: "Choose one of the options." };
  const { organizationId, userId, person } = who;
  const data = next
    ? { standing: next, standingNote: String(note).trim().slice(0, 500) || null, standingByUserId: userId, standingAt: new Date() }
    : { standing: null, standingNote: null, standingByUserId: null, standingAt: null };
  await prisma.$transaction(async (tx) => {
    await tx.employeeRegistration.upsert({ where: { employeeId: person.id }, create: { organizationId, employeeId: person.id, ...data }, update: data });
    await recordAuditEvent(tx, {
      userId,
      organizationId,
      moduleKey: "hr",
      action: "SET_ONBOARDING_STANDING",
      entityType: "Employee",
      entityId: person.id,
      description: `Recorded onboarding as "${next ? STANDING_LABEL[next] : NOT_ASSESSED_LABEL}".`,
      oldValues: { standing: person.registration?.standing ?? null, note: person.registration?.standingNote ?? null },
      newValues: { standing: data.standing, note: data.standingNote },
      ...who.audit,
    });
  });
  refresh(person.id);
  return { ok: true, message: "Saved." };
}

/** Onboarding for only what is missing, for someone who already works here. */
export async function startPartialOnboarding(employeeId: string, requirementKeys: string[]): Promise<Result> {
  const who = await hrFor(employeeId);
  if (!who.ok) return who;
  const { organizationId, userId, person } = who;
  const keys = REQUIREMENT_CATALOGUE.onboarding.map((r) => r.key).filter((k) => Array.isArray(requirementKeys) && requirementKeys.includes(k));
  if (keys.length === 0) return { ok: false, message: "Tick at least one thing that is missing." };
  if (person.onboardingCases.length > 0) return { ok: false, message: "Their onboarding is already open. Add a task there instead." };
  if (person.offboardingCases.length > 0) return { ok: false, message: "They are leaving, so onboarding can't start." };
  const opened = await openEmployeeOnboardingCase({ organizationId, employeeId: person.id, openedByUserId: userId, caseType: "CONTINUING", tasks: requirementTasks(keys) });
  await recordAuditEvent(prisma, {
    userId,
    organizationId,
    moduleKey: "hr",
    action: "CREATE",
    entityType: "EmployeeOnboardingCase",
    entityId: opened.id,
    description: "Opened onboarding for what was missing.",
    newValues: { employeeId: person.id, requirements: keys },
    ...who.audit,
  });
  await reconcileCase("onboarding", opened.id).catch((error: unknown) => console.error("[lifecycle] new case not brought up to date yet:", error));
  refresh(person.id);
  return { ok: true, message: "Onboarding started for what is missing." };
}
