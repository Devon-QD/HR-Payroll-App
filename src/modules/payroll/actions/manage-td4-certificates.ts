"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { checkPayrollApprover } from "@/src/modules/approvals/services/payroll-approval-guard";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import type { Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { TD4_TYPES } from "@/src/modules/payroll/lib/td4";
import {
  approvableTd4Drafts,
  latestTd4Certificates,
  parseTd4Figures,
  planTd4Drafts,
  TD4_FILING_STATUSES,
  type Td4CertificateHead,
  type Td4FilingStatus,
} from "@/src/modules/payroll/lib/td4-certificates";

const PREPARE = ["payroll.manage", "payroll.setup"] as const;
const APPROVE = ["payroll.manage", "payroll.setup", "payroll.pay_runs.approve"] as const;

function readYear(formData: FormData): number | null {
  const year = Number(formData.get("year"));
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}

function revalidateTd4() {
  revalidatePath("/reports/payroll/td4", "layout");
  revalidatePath("/me/td4");
}

async function certificateHeads(organizationId: string, year: number) {
  const rows = await prisma.td4Certificate.findMany({
    where: { organizationId, incomeYear: year },
    select: { id: true, employeeId: true, version: true, status: true, figures: true, preparedByUserId: true },
  });
  const latest = latestTd4Certificates(rows);
  const heads = new Map<string, Td4CertificateHead & { preparedByUserId: string | null }>();
  for (const [employeeId, row] of latest) {
    heads.set(employeeId, { id: row.id, employeeId, version: row.version, status: row.status, figures: parseTd4Figures(row.figures), preparedByUserId: row.preparedByUserId });
  }
  return heads;
}

/**
 * Generate (or refresh) a draft TD4 certificate for everyone on the year's
 * return. Only when nothing blocks filing. Approved and issued certificates
 * are never touched; ones whose figures have since changed are reported
 * (they need an amendment).
 */
export async function generateTd4Drafts(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...PREPARE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  if (!organizationId || !year) return { status: "error", message: "Choose an income year." };

  const annual = await getTd4AnnualReturn(year);
  if (!annual.ready) return { status: "error", message: "Fix the things listed under \"Things to fix\" first; drafts are made only from a TD4 that's ready to file." };

  const plan = planTd4Drafts(annual.records, await certificateHeads(organizationId, year));
  const typeOf = (employeeId: string) => annual.records.find((record) => record.employeeId === employeeId)?.td4Type ?? "Income";
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    for (const { record, version } of plan.create) {
      await tx.td4Certificate.create({
        data: {
          organizationId,
          employeeId: record.employeeId,
          incomeYear: year,
          version,
          certificateType: record.td4Type,
          figures: record as unknown as Prisma.InputJsonValue,
          preparedByUserId: actor.actor.userId,
        },
      });
    }
    for (const { id, record } of plan.refresh) {
      await tx.td4Certificate.update({
        where: { id },
        data: { figures: record as unknown as Prisma.InputJsonValue, certificateType: typeOf(record.employeeId), preparedByUserId: actor.actor.userId, preparedAt: new Date() },
      });
    }
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "Td4Certificate",
      entityId: `td4:${year}`,
      description: `TD4 ${year}: generated ${plan.create.length} draft certificate(s), refreshed ${plan.refresh.length}.`,
      newValues: { year, created: plan.create.length, refreshed: plan.refresh.length, unchanged: plan.unchanged.length, changedAfterApproval: plan.changedAfterApproval.length },
      ...metadata,
    });
  });
  revalidateTd4();
  const parts = [`${plan.create.length} new`, `${plan.refresh.length} refreshed`, `${plan.unchanged.length} already up to date`];
  const changed = plan.changedAfterApproval.length
    ? ` ${plan.changedAfterApproval.length} approved or issued certificate(s) no longer match the TD4; amend them from the employee's TD4 page.`
    : "";
  return { status: "success", message: `Drafts: ${parts.join(", ")}.${changed}` };
}

/**
 * Approve every draft for the year whose figures still match the TD4.
 * Follows Settings → Approval routes → TD4 certificates (maker-checker:
 * whoever generated the drafts can't approve them, unless that's turned off).
 */
export async function approveTd4Certificates(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...APPROVE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  if (!organizationId || !year) return { status: "error", message: "Choose an income year." };

  const heads = await certificateHeads(organizationId, year);
  const drafts = [...heads.values()].filter((head) => head.status === "DRAFT");
  if (drafts.length === 0) return { status: "error", message: "There are no draft certificates to approve." };
  const approver = await checkPayrollApprover({
    organizationId,
    processKey: "payroll:td4",
    actor: { userId: actor.actor.userId, employeeId: actor.actor.employeeId, permissions: actor.actor.permissions },
    preparerUserIds: drafts.map((draft) => draft.preparedByUserId),
  });
  if (!approver.ok) return { status: "error", message: approver.message };

  const annual = await getTd4AnnualReturn(year);
  if (!annual.ready) return { status: "error", message: "Something now blocks filing (see \"Things to fix\"). Fix it and generate drafts again before approving." };
  const { ok, stale } = approvableTd4Drafts(drafts, annual.records);
  if (stale.length > 0) {
    return { status: "error", message: `${stale.length} draft(s) no longer match the TD4 (pay or settings changed since they were made). Generate drafts again, then approve.` };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.td4Certificate.updateMany({ where: { id: { in: ok }, status: "DRAFT" }, data: { status: "APPROVED", approvedByUserId: actor.actor.userId, approvedAt: now } });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "APPROVE",
      entityType: "Td4Certificate",
      entityId: `td4:${year}`,
      description: `TD4 ${year}: approved ${ok.length} certificate(s).`,
      newValues: { year, approved: ok },
      ...metadata,
    });
  });
  revalidateTd4();
  return { status: "success", message: `Approved ${ok.length} TD4 certificate(s). Issue them to make them visible to employees.` };
}

/**
 * Issue every approved certificate for the year: employees see it under
 * My Profile → Pay → TD4 and get a notification (no email). An issued
 * amendment supersedes the version it replaces.
 */
export async function issueTd4Certificates(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...PREPARE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  if (!organizationId || !year) return { status: "error", message: "Choose an income year." };

  const approved = await prisma.td4Certificate.findMany({
    where: { organizationId, incomeYear: year, status: "APPROVED" },
    select: { id: true, employeeId: true, version: true },
  });
  if (approved.length === 0) return { status: "error", message: "There are no approved certificates to issue." };
  const filing = await prisma.td4EmployerFiling.findUnique({ where: { organizationId_incomeYear: { organizationId, incomeYear: year } }, select: { status: true } });
  const metadata = await getAuditRequestMetadata(formData);
  let amended = 0;
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    for (const cert of approved) {
      await tx.td4Certificate.update({ where: { id: cert.id }, data: { status: "ISSUED", issuedByUserId: actor.actor.userId, issuedAt: now } });
      const replaced = await tx.td4Certificate.updateMany({
        where: { organizationId, employeeId: cert.employeeId, incomeYear: year, version: { lt: cert.version }, status: { in: ["APPROVED", "ISSUED"] } },
        data: { status: "SUPERSEDED", supersededAt: now, supersededByCertificateId: cert.id },
      });
      if (replaced.count > 0) amended += 1;
    }
    if (amended > 0 && (filing?.status === "SUBMITTED" || filing?.status === "ACCEPTED")) {
      await tx.td4EmployerFiling.update({ where: { organizationId_incomeYear: { organizationId, incomeYear: year } }, data: { amendedReturnNeeded: true } });
    }
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "Td4Certificate",
      entityId: `td4:${year}`,
      description: `TD4 ${year}: issued ${approved.length} certificate(s)${amended ? `, ${amended} replacing an earlier version` : ""}.`,
      newValues: { year, issued: approved.map((cert) => cert.id), amended },
      ...metadata,
    });
  });

  // In-app notification for each employee who can sign in (email isn't set up).
  const users = await prisma.user.findMany({
    where: { employeeId: { in: approved.map((cert) => cert.employeeId) }, isActive: true },
    select: { id: true },
  });
  if (users.length > 0) {
    await createSystemNotification({
      title: `Your ${year} TD4 is ready`,
      message: `Your TD4 (Certificate of Emoluments) for ${year} is under My Profile → Pay → TD4. Check it and tell HR if anything looks wrong.`,
      moduleKey: "payroll",
      actionUrl: "/me/td4",
      relatedType: "Td4Certificate",
      recipients: users.map((user) => ({ userId: user.id, sendEmail: false })),
    }).catch(() => undefined);
  }
  revalidateTd4();
  return { status: "success", message: `Issued ${approved.length} TD4 certificate(s). Employees can see them under My Profile → Pay → TD4.` };
}

/** Record the employer's TD4 return: date uploaded to e-Tax, IRD reference, status. Audited. */
export async function saveTd4Filing(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...PREPARE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  if (!organizationId || !year) return { status: "error", message: "Choose an income year." };
  const status = String(formData.get("status") ?? "") as Td4FilingStatus;
  if (!TD4_FILING_STATUSES.includes(status)) return { status: "error", message: "Choose a status." };
  const submittedRaw = String(formData.get("submittedOn") ?? "").trim();
  const submittedOn = submittedRaw ? new Date(`${submittedRaw}T00:00:00Z`) : null;
  if (submittedOn && Number.isNaN(submittedOn.getTime())) return { status: "error", message: "The date isn't valid." };
  if (status !== "NOT_FILED" && !submittedOn) return { status: "error", message: "Enter the date the return was uploaded to e-Tax." };
  const reference = String(formData.get("acknowledgementReference") ?? "").trim().slice(0, 120) || null;
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000) || null;
  const amendedReturnNeeded = formData.get("amendedReturnNeeded") === "on";

  const key = { organizationId_incomeYear: { organizationId, incomeYear: year } };
  const before = await prisma.td4EmployerFiling.findUnique({ where: key, select: { status: true, submittedOn: true, acknowledgementReference: true, notes: true, amendedReturnNeeded: true } });
  const data = { status, submittedOn, acknowledgementReference: reference, notes, amendedReturnNeeded, recordedByUserId: actor.actor.userId };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const row = await tx.td4EmployerFiling.upsert({ where: key, update: data, create: { organizationId, incomeYear: year, ...data }, select: { id: true } });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: before ? "UPDATE" : "CREATE",
      entityType: "Td4EmployerFiling",
      entityId: row.id,
      description: `TD4 ${year} return: ${status.toLowerCase().replace("_", " ")}.`,
      oldValues: before ? { ...before, submittedOn: before.submittedOn?.toISOString().slice(0, 10) ?? null } : undefined,
      newValues: { ...data, submittedOn: submittedRaw || null },
      ...metadata,
    });
  });
  revalidateTd4();
  return { status: "success", message: "TD4 return record saved." };
}

/** Set one person's certificate type (Income, Pension, Severance) for the year. Not once approved: amend instead. */
export async function setTd4CertificateType(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...PREPARE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  const employeeId = String(formData.get("employeeId") ?? "");
  const type = String(formData.get("certificateType") ?? "");
  if (!organizationId || !year || !employeeId || !(TD4_TYPES as readonly string[]).includes(type)) return { status: "error", message: "Choose a certificate type." };
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, organizationId }, select: { id: true } });
  if (!employee) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };

  const key = { organizationId_employeeId_incomeYear: { organizationId, employeeId, incomeYear: year } };
  const before = await prisma.td4EmployeeYear.findUnique({ where: key, select: { certificateType: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const row = await tx.td4EmployeeYear.upsert({
      where: key,
      update: { certificateType: type, decidedByUserId: actor.actor.userId, decidedAt: new Date() },
      create: { organizationId, employeeId, incomeYear: year, certificateType: type, paidBeforeEdgeConnect: null, decidedByUserId: actor.actor.userId },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: before ? "UPDATE" : "CREATE",
      entityType: "Td4EmployeeYear",
      entityId: row.id,
      description: `TD4 ${year}: certificate type set to ${type}.`,
      oldValues: before ?? undefined,
      newValues: { employeeId, incomeYear: year, certificateType: type },
      ...metadata,
    });
  });
  revalidateTd4();
  return { status: "success", message: `Certificate type set to ${type}.` };
}

/**
 * Amend an approved or issued certificate whose figures no longer match the
 * TD4 (a payslip was corrected, an opening balance added, a pay item moved):
 * a new draft version with the reason. The original stays as it is until the
 * new version is approved and issued, then it is marked Superseded. Audited.
 */
export async function amendTd4Certificate(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor(...PREPARE);
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const year = readYear(formData);
  const employeeId = String(formData.get("employeeId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 500);
  if (!organizationId || !year || !employeeId) return { status: "error", message: "Choose a certificate to amend." };
  if (reason.length < 10) return { status: "error", message: "Say why the certificate is being corrected (at least 10 characters)." };

  const head = (await certificateHeads(organizationId, year)).get(employeeId);
  if (!head || (head.status !== "APPROVED" && head.status !== "ISSUED")) {
    return { status: "error", message: "Only an approved or issued certificate can be amended; a draft just follows the TD4." };
  }
  const annual = await getTd4AnnualReturn(year);
  const record = annual.records.find((row) => row.employeeId === employeeId);
  if (!record) return { status: "error", message: "This person is no longer on the TD4 for the year." };
  if (head.figures && planTd4Drafts([record], new Map([[employeeId, head]])).changedAfterApproval.length === 0) {
    return { status: "error", message: "The certificate already matches the TD4; there's nothing to amend." };
  }
  const blocking = annual.issues.filter((issue) => (issue.kind ?? "error") !== "warning" && (issue.employeeId === employeeId || issue.employeeId == null));
  if (blocking.length > 0) return { status: "error", message: "Fix the things listed for this person (and the employer) first." };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const created = await tx.td4Certificate.create({
      data: {
        organizationId,
        employeeId,
        incomeYear: year,
        version: head.version + 1,
        certificateType: record.td4Type,
        figures: record as unknown as Prisma.InputJsonValue,
        preparedByUserId: actor.actor.userId,
        amendmentReason: reason,
      },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "CREATE",
      entityType: "Td4Certificate",
      entityId: created.id,
      description: `TD4 ${year}: amendment drafted (version ${head.version + 1} replaces version ${head.version}).`,
      oldValues: { certificateId: head.id, version: head.version, status: head.status },
      newValues: { version: head.version + 1, reason },
      ...metadata,
    });
  });
  revalidateTd4();
  return { status: "success", message: `Amendment drafted as version ${head.version + 1}. It needs approval, then issue it to replace version ${head.version}.` };
}
