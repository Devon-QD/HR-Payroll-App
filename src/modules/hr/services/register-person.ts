import "server-only";

import { EmploymentType, NotificationSeverity, UserAuthTokenPurpose, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { draftValue, payloadToFormData, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { normalizeLoginEmail } from "@/src/modules/auth/lib/employee-login-email";
import { sendAccountLinkEmail } from "@/src/modules/auth/services/auth-tokens";
import { provisionEmployeeUser, syncEmployeeUserLoginEmail } from "@/src/modules/auth/services/provision-employee-user";
import { describeEmergencyContacts } from "@/src/modules/hr/lib/emergency-contacts";
import { employeeSequenceCodeFor, formatNewEmployeeNumber } from "@/src/modules/hr/lib/employee-numbering";
import { planEmployeeSignIn } from "@/src/modules/hr/lib/employee-sign-in";
import { redactIdentityForAudit } from "@/src/modules/hr/lib/redact-identity";
import {
  alreadyWorksHere,
  chosenRequirements,
  hasLeft,
  parsePayrollChoice,
  parseStanding,
  registrationMethod,
  registrationProblems,
  requirementTasks,
  type RegistrationMethod,
} from "@/src/modules/hr/lib/registration";
import { isFullEmployee, WorkforceCategory } from "@/src/modules/hr/lib/workforce-category";
import { replaceEmergencyContacts } from "@/src/modules/hr/services/emergency-contacts";
import { mapEmployeeWriteError, parseDate, validateEmployee, validateStructureSelection } from "@/src/modules/hr/services/employee-form-values";
import { openEmployeeOnboardingCase } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { reconcileCase } from "@/src/modules/hr/services/lifecycle-tasks";
import { syncHireAccessRoles } from "@/src/modules/hr/services/sync-hire-access-roles";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { allocateSystemSequenceValue } from "@/src/modules/numbering/services/numbering-service";

export type RegisterActor = {
  organizationId: string;
  /** Who approved it. */
  userId: string;
  enteredByUserId: string | null;
  audit: AuditRequestMetadata;
};
export type RegisterResult =
  | { ok: true; employeeId: string; workforceCategory: string; notice: string | null }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

type Tx = Prisma.TransactionClient;
type Values = ReturnType<typeof validateEmployee>["values"];
type Invite = { userId: string; email: string; firstName: string; rawToken: string };

/** Shown to the person approving, unlike an unexpected fault. */
class Refused extends Error {}

/**
 * Creates the record an approved entry describes, or brings back the old one.
 * The caller has checked that the actor may do it. Everything about the person
 * is written together; onboarding opens afterwards and can be retried by HR.
 */
export async function registerPerson(actor: RegisterActor, payload: DraftPayload): Promise<RegisterResult> {
  const method = registrationMethod(payload);
  const validation = validateEmployee(payloadToFormData(payload));
  const fieldErrors = { ...validation.fieldErrors, ...registrationProblems(payload, todayIsoDate()) };
  const problems = Object.values(fieldErrors);
  if (problems.length > 0) {
    return { ok: false, message: problems.length === 1 ? problems[0]! : "Some details need fixing.", fieldErrors };
  }
  const { values } = validation;
  const departmentId = isFullEmployee(values.workforceCategory) ? values.departmentId : null;
  const positionId = isFullEmployee(values.workforceCategory) ? values.positionId : null;
  const structureError = await validateStructureSelection(actor.organizationId, departmentId, positionId);
  if (structureError) return { ok: false, message: structureError };

  // Entries made before the choice existed sent the invitation.
  const invite = method === null || (method !== "BULK" && draftValue(payload, "sendInvite") === "on");
  const input = { values, departmentId, positionId, payload, method };
  let saved: { employeeId: string; invite: Invite | null };
  try {
    saved = await prisma.$transaction((tx) => (method === "RETURNING" ? bringBack(tx, actor, input) : create(tx, actor, input)));
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    console.error("Unable to register person:", error);
    return { ok: false, message: mapEmployeeWriteError(error, "The employee record could not be created.") };
  }

  // After the commit, so an entry that failed sends and opens nothing.
  await syncHireAccessRoles(saved.employeeId).catch((error: unknown) => console.error("[registration] access roles not synced:", error));
  if (invite && saved.invite) {
    await sendAccountLinkEmail({ ...saved.invite, purpose: UserAuthTokenPurpose.INVITE }).catch((error: unknown) => {
      console.error("Employee invite email failed:", error);
    });
  }
  if (method && parsePayrollChoice(draftValue(payload, "payrollChoice")) === "NOW") {
    await askPayroll(actor, saved.employeeId, values).catch((error: unknown) => console.error("[registration] Payroll not told:", error));
  }
  const notice = await startOnboarding(actor, saved.employeeId, method, payload, values);
  return { ok: true, employeeId: saved.employeeId, workforceCategory: values.workforceCategory, notice };
}

type Input = { values: Values; departmentId: string | null; positionId: string | null; payload: DraftPayload; method: RegistrationMethod | null };

async function newNumber(tx: Tx, organizationId: string, category: Values["workforceCategory"]): Promise<string> {
  const sequenceCode = employeeSequenceCodeFor(category);
  // Someone already working here may have been added with a number ahead of the sequence.
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const next = await allocateSystemSequenceValue(tx, {
      organizationId,
      sequenceCode,
      missingError: `The ${sequenceCode} numbering sequence is not configured.`,
    });
    const employeeNumber = formatNewEmployeeNumber(category, next);
    if (!(await tx.employee.findFirst({ where: { organizationId, employeeNumber }, select: { id: true } }))) return employeeNumber;
  }
  throw new Refused("No free employee number was found. Check the numbering settings.");
}

async function create(tx: Tx, actor: RegisterActor, { values, departmentId, positionId, payload, method }: Input) {
  const { organizationId } = actor;
  const signIn = planEmployeeSignIn({ workforceCategory: values.workforceCategory, personalEmail: values.personalEmail, hasUser: false }) === "create";
  const loginEmail = signIn && values.personalEmail ? normalizeLoginEmail(values.personalEmail) : null;

  const here = alreadyWorksHere(method);
  const given = here ? draftValue(payload, "existingNumber") : "";
  if (given && (await tx.employee.findFirst({ where: { organizationId, employeeNumber: { equals: given, mode: "insensitive" } }, select: { id: true } }))) {
    throw new Refused(`Employee number ${given} is already in use.`);
  }
  const employee = await tx.employee.create({
    data: {
      organizationId,
      employeeNumber: given || (await newNumber(tx, organizationId, values.workforceCategory)),
      firstName: values.firstName,
      middleName: values.middleName,
      lastName: values.lastName,
      preferredName: values.preferredName,
      workEmail: values.workEmail,
      personalEmail: values.personalEmail,
      phone: values.phone,
      address: values.address,
      emergencyContactName: values.emergencyContactName,
      emergencyContactPhone: values.emergencyContactPhone,
      emergencyContactRelationship: values.emergencyContactRelationship,
      dateOfBirth: values.dateOfBirth,
      nisNumber: values.nisNumber,
      birNumber: values.birNumber,
      idType: values.idType,
      idNumber: values.idNumber,
      workforceCategory: values.workforceCategory,
      employmentStatus: values.employmentStatus,
      employmentType: values.employmentType,
      hireDate: values.hireDate!,
      // Termination belongs on leavers / contract close — not at hire.
      terminationDate: null,
      departmentId,
      positionId,
    },
  });
  if (values.emergencyContacts.length > 0) await replaceEmergencyContacts(tx, employee.id, values.emergencyContacts);
  await place(tx, employee.id, {
    departmentId,
    positionId,
    startDate: here ? (parseDate(draftValue(payload, "jobStartDate")) ?? employee.hireDate) : employee.hireDate,
    reason: here ? "The job they already held when they were added." : "Initial organizational assignment.",
    type: "INITIAL_APPOINTMENT",
  });

  let invite: Invite | null = null;
  if (loginEmail) {
    const login = await provisionEmployeeUser(employee.id, tx);
    if (login.inviteToken) invite = { userId: login.userId, email: login.email, firstName: login.firstName ?? employee.firstName, rawToken: login.inviteToken };
  }
  await recordRegistration(tx, actor, employee.id, method, payload);
  if (method) await recordPayrollChoice(tx, actor, employee.id, payload);
  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId,
    moduleKey: "hr",
    action: "CREATE",
    entityType: "Employee",
    entityId: employee.id,
    description: `Created employee ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
    newValues: {
      registrationMethod: method,
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      middleName: employee.middleName,
      lastName: employee.lastName,
      preferredName: employee.preferredName,
      workEmail: employee.workEmail,
      personalEmail: employee.personalEmail,
      phone: employee.phone,
      address: employee.address,
      emergencyContacts: describeEmergencyContacts(values.emergencyContacts),
      dateOfBirth: employee.dateOfBirth,
      nisNumber: redactIdentityForAudit(employee.nisNumber),
      birNumber: redactIdentityForAudit(employee.birNumber),
      idType: employee.idType,
      idNumber: redactIdentityForAudit(employee.idNumber),
      workforceCategory: employee.workforceCategory,
      employmentStatus: employee.employmentStatus,
      employmentType: employee.employmentType,
      hireDate: employee.hireDate,
      terminationDate: null,
      departmentId,
      positionId,
      loginEmail,
    },
    ...actor.audit,
  });
  return { employeeId: employee.id, invite };
}

async function place(
  tx: Tx,
  employeeId: string,
  input: { departmentId: string | null; positionId: string | null; startDate: Date; reason: string; type: "INITIAL_APPOINTMENT" | "OTHER" },
) {
  if (!input.departmentId) return;
  const jobDescription = input.positionId
    ? await tx.positionJobDescription.findFirst({
        where: { positionId: input.positionId, isCurrent: true, status: "ACTIVE" },
        orderBy: { versionNumber: "desc" },
        select: { id: true },
      })
    : null;
  await tx.employeeAssignment.create({
    data: {
      employeeId,
      departmentId: input.departmentId,
      positionId: input.positionId,
      jobDescriptionId: jobDescription?.id ?? null,
      assignmentType: input.type,
      startDate: input.startDate,
      isCurrent: true,
      isActing: false,
      reason: input.reason,
    },
  });
}

async function recordRegistration(tx: Tx, actor: RegisterActor, employeeId: string, method: RegistrationMethod | null, payload: DraftPayload) {
  if (!method) return;
  const standing = alreadyWorksHere(method) && method !== "PARTIAL" ? parseStanding(draftValue(payload, "standing")) : null;
  const data = {
    method,
    enteredByUserId: actor.enteredByUserId,
    approvedByUserId: actor.userId,
    standing,
    standingNote: standing ? draftValue(payload, "standingNote").slice(0, 500) || null : null,
    standingByUserId: standing ? actor.enteredByUserId : null,
    standingAt: standing ? new Date() : null,
  };
  await tx.employeeRegistration.upsert({
    where: { employeeId },
    create: { organizationId: actor.organizationId, employeeId, ...data },
    update: data,
  });
}

/** Only what HR said. Payroll can change it on the person's payroll page. */
async function recordPayrollChoice(tx: Tx, actor: RegisterActor, employeeId: string, payload: DraftPayload) {
  const choice = parsePayrollChoice(draftValue(payload, "payrollChoice"));
  if (!choice) return;
  const data = {
    paidHere: choice !== "NOT_HERE",
    note: choice === "NOT_HERE" ? draftValue(payload, "payrollNote").slice(0, 300) : null,
    decidedByUserId: actor.enteredByUserId ?? actor.userId,
    decidedAt: new Date(),
  };
  // Somebody coming back may have been paid elsewhere before.
  if (choice === "NOT_HERE") {
    await tx.employeePayrollStanding.upsert({ where: { employeeId }, create: { organizationId: actor.organizationId, employeeId, ...data }, update: data });
  } else await tx.employeePayrollStanding.updateMany({ where: { employeeId }, data });
}

async function askPayroll(actor: RegisterActor, employeeId: string, values: Values) {
  const recipients = await resolveRecipientsByPermissions(actor.organizationId, ["payroll.setup", "payroll.manage"], { sendEmail: true });
  if (recipients.length === 0) return;
  await createSystemNotification({
    title: "Payroll to set up",
    message: `${values.firstName} ${values.lastName} was added. HR asked for their payroll to be set up now.`,
    severity: NotificationSeverity.INFORMATION,
    moduleKey: "payroll",
    actionUrl: `/payroll/employees/${employeeId}`,
    relatedType: "Employee",
    relatedId: employeeId,
    recipients,
    email: { subject: "Payroll to set up", actionLabel: "Open payroll setup" },
  });
}

/** Why this person can't come back yet, or null. */
export async function returnBlocker(client: Tx | typeof prisma, organizationId: string, employeeId: string): Promise<string | null> {
  const person = await client.employee.findFirst({
    where: { id: employeeId, organizationId, deletedAt: null },
    select: {
      employmentStatus: true,
      workforceCategory: true,
      offboardingCases: { where: { status: { in: ["OPEN", "CLEARED"] } }, select: { id: true }, take: 1 },
      onboardingCases: { where: { status: { in: ["OPEN", "READY"] } }, select: { id: true }, take: 1 },
      contracts: { where: { isCurrent: true, status: "ACTIVE" }, select: { id: true }, take: 1 },
    },
  });
  if (!person || person.workforceCategory === "BOARD") return "We couldn't find this person. Their record may have been deleted — refresh the page.";
  if (!hasLeft(person.employmentStatus)) return "This person still works here.";
  if (person.offboardingCases.length > 0) return "Their exit is still open. Finish or cancel it first.";
  if (person.onboardingCases.length > 0) return "Their earlier onboarding is still open. Cancel it first.";
  if (person.contracts.length > 0) return "Their last contract is still active. Close it first.";
  return null;
}

/**
 * The same record, with a new start. The earlier time is kept as its own row,
 * and contracts, leave, pay, equipment and documents stay where they are. A
 * closed login stays closed: opening it again belongs to Access.
 */
async function bringBack(tx: Tx, actor: RegisterActor, { values, departmentId, positionId, payload }: Input) {
  const { organizationId } = actor;
  const employeeId = draftValue(payload, "returningEmployeeId");
  await lockAdvisoryXact(tx, "person-return", organizationId, employeeId);
  const blocker = await returnBlocker(tx, organizationId, employeeId);
  if (blocker) throw new Refused(blocker);
  const before = await tx.employee.findUniqueOrThrow({
    where: { id: employeeId },
    include: { position: { select: { title: true } }, department: { select: { name: true } }, user: { select: { id: true } } },
  });
  const lastDay = before.terminationDate ?? parseDate(draftValue(payload, "lastDay"));
  if (!lastDay) throw new Refused("Their last day is not on file. Return the entry so it can be added.");
  if (lastDay < before.hireDate) throw new Refused("Their last day is before their old start date. Correct their record first.");
  const startDate = values.hireDate!;
  if (startDate <= lastDay) throw new Refused("The new start date must be after their last day.");

  await tx.employeePreviousPeriod.create({
    data: {
      organizationId,
      employeeId,
      startDate: before.hireDate,
      endDate: lastDay,
      leftAs: before.employmentStatus,
      employmentType: before.employmentType,
      jobTitle: before.position?.title ?? null,
      departmentName: before.department?.name ?? null,
      recordedByUserId: actor.userId,
    },
  });
  // Seats nobody closed when they left end on their last day.
  const seats = await tx.employeeAssignment.findMany({
    where: { employeeId, OR: [{ isCurrent: true }, { endDate: null }, { endDate: { gt: lastDay } }] },
    select: { id: true, startDate: true, endDate: true },
  });
  for (const seat of seats) {
    const end = seat.endDate && seat.endDate < lastDay ? seat.endDate : lastDay;
    await tx.employeeAssignment.update({ where: { id: seat.id }, data: { isCurrent: false, endDate: end < seat.startDate ? seat.startDate : end } });
  }

  // Only what was entered: a blank never erases something on file.
  const entered = Object.fromEntries(
    (["firstName", "middleName", "lastName", "preferredName", "workEmail", "personalEmail", "phone", "address", "dateOfBirth", "nisNumber", "birNumber", "idType", "idNumber"] as const)
      .filter((key) => values[key] !== null && values[key] !== "")
      .map((key) => [key, values[key]]),
  ) as Prisma.EmployeeUncheckedUpdateInput;
  const after = await tx.employee.update({
    where: { id: employeeId },
    data: {
      ...entered,
      ...(values.emergencyContacts.length > 0
        ? {
            emergencyContactName: values.emergencyContactName,
            emergencyContactPhone: values.emergencyContactPhone,
            emergencyContactRelationship: values.emergencyContactRelationship,
          }
        : {}),
      workforceCategory: values.workforceCategory,
      employmentType: values.employmentType,
      employmentStatus: "ACTIVE",
      hireDate: startDate,
      terminationDate: null,
      isArchived: false,
      fileFrozenAt: null,
      departmentId,
      positionId,
    },
  });
  if (values.emergencyContacts.length > 0) await replaceEmergencyContacts(tx, employeeId, values.emergencyContacts);
  await place(tx, employeeId, { departmentId, positionId, startDate, reason: "Returned to the organisation.", type: "INITIAL_APPOINTMENT" });

  let invite: Invite | null = null;
  if (before.user) {
    if (after.personalEmail && after.personalEmail !== before.personalEmail) await syncEmployeeUserLoginEmail(before.user.id, employeeId, tx);
  } else if (after.personalEmail && after.workforceCategory !== WorkforceCategory.BOARD) {
    const login = await provisionEmployeeUser(employeeId, tx);
    if (login.inviteToken) invite = { userId: login.userId, email: login.email, firstName: after.firstName, rawToken: login.inviteToken };
  }
  await recordRegistration(tx, actor, employeeId, "RETURNING", payload);
  await recordPayrollChoice(tx, actor, employeeId, payload);
  const shown = (row: typeof after) => ({
    employmentStatus: row.employmentStatus,
    employmentType: row.employmentType,
    hireDate: row.hireDate,
    terminationDate: row.terminationDate,
    departmentId: row.departmentId,
    positionId: row.positionId,
    firstName: row.firstName,
    lastName: row.lastName,
    personalEmail: row.personalEmail,
    phone: row.phone,
    address: row.address,
    nisNumber: redactIdentityForAudit(row.nisNumber),
    birNumber: redactIdentityForAudit(row.birNumber),
    idNumber: redactIdentityForAudit(row.idNumber),
  });
  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId,
    moduleKey: "hr",
    action: "REHIRE",
    entityType: "Employee",
    entityId: employeeId,
    description: `Brought back ${after.employeeNumber} — ${after.firstName} ${after.lastName}.`,
    oldValues: shown(before),
    newValues: shown(after),
    ...actor.audit,
  });
  return { employeeId, invite };
}

/** Returns a note for HR when it could not be opened. The record is already saved. */
async function startOnboarding(actor: RegisterActor, employeeId: string, method: RegistrationMethod | null, payload: DraftPayload, values: Values): Promise<string | null> {
  const requirements = chosenRequirements(payload);
  const template = draftValue(payload, "onboardingTemplateId");
  const full = (method === "NEW" || method === "RETURNING") && template !== "NONE";
  const partial = (method === "PARTIAL" || method === "BULK") && requirements.length > 0;
  if (!full && !partial) return null;
  try {
    const opened = await openEmployeeOnboardingCase({
      organizationId: actor.organizationId,
      employeeId,
      openedByUserId: actor.userId,
      caseType:
        method === "RETURNING"
          ? "REHIRE"
          : partial
            ? "CONTINUING"
            : isFullEmployee(values.workforceCategory) && values.employmentType !== EmploymentType.CONSULTANT
              ? "NEW_HIRE"
              : "CONTRACTOR",
      proposedStartDate: values.hireDate,
      ...(partial ? { tasks: requirementTasks(requirements) } : { templateId: template || null }),
    });
    await recordAuditEvent(prisma, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeOnboardingCase",
      entityId: opened.id,
      description: partial ? "Opened onboarding for what was missing." : "Opened onboarding with the new record.",
      newValues: { employeeId, requirements },
      ...actor.audit,
    });
    await reconcileCase("onboarding", opened.id).catch((error: unknown) => console.error("[lifecycle] new case not brought up to date yet:", error));
    return null;
  } catch (error) {
    console.error("[registration] onboarding not opened:", error);
    await prisma.employeeRegistration.updateMany({
      where: { employeeId },
      data: { standing: "RETROSPECTIVE_REQUIRED", standingNote: "Onboarding could not be opened when they were added.", standingAt: new Date() },
    });
    return "Their onboarding could not be opened. Start it from Joining and leaving on their record.";
  }
}
