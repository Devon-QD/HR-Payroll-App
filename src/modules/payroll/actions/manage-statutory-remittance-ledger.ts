"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  canMarkRemittancePaidFiled,
  canMarkRemittancePrepared,
  type StatutoryRemittanceAgencyCode,
} from "@/src/modules/payroll/lib/statutory-remittance-ledger";
import { remittanceKitHref } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export type RemittanceLedgerFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateRemittancePaths(periodKey: string) {
  revalidatePath(remittanceKitHref(periodKey).split("?")[0]!);
  revalidatePath("/reports/payroll/remittance-kit");
  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
}

async function loadLedgerEntry(entryId: string, organizationId: string) {
  return prisma.statutoryRemittanceLedgerEntry.findFirst({
    where: { id: entryId, organizationId },
    select: {
      id: true,
      agency: true,
      status: true,
      amountDue: true,
      reference: true,
      payrollPeriod: { select: { id: true, periodKey: true, name: true } },
    },
  });
}

export async function markStatutoryRemittancePrepared(
  _previousState: RemittanceLedgerFormState,
  formData: FormData,
): Promise<RemittanceLedgerFormState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const entryId = textValue(formData, "entryId");
  if (!entryId) {
    return { status: "error", message: "Ledger entry is required." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const entry = await loadLedgerEntry(entryId, organization.id);
  if (!entry) {
    return { status: "error", message: "Remittance ledger entry not found." };
  }

  if (!canMarkRemittancePrepared(entry.status)) {
    return {
      status: "error",
      message: `${entry.agency} remittance is already ${entry.status.toLowerCase().replaceAll("_", " ")}.`,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();

  await prisma.$transaction(async (transaction) => {
    await transaction.statutoryRemittanceLedgerEntry.update({
      where: { id: entry.id },
      data: {
        status: "PREPARED",
        preparedAt: now,
        preparedByUserId: actor.actor.userId,
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "StatutoryRemittanceLedgerEntry",
        entityId: entry.id,
        description: `Marked ${entry.agency} remittance prepared for ${entry.payrollPeriod.periodKey}.`,
        oldValues: { status: entry.status },
        newValues: { status: "PREPARED", preparedAt: now.toISOString() },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidateRemittancePaths(entry.payrollPeriod.periodKey);
  return {
    status: "success",
    message: `${entry.agency} remittance marked prepared.`,
  };
}

export async function markStatutoryRemittancePaidFiled(
  _previousState: RemittanceLedgerFormState,
  formData: FormData,
): Promise<RemittanceLedgerFormState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const entryId = textValue(formData, "entryId");
  const reference = textValue(formData, "reference");
  const paidFiledOn = textValue(formData, "paidFiledOn");
  const notes = textValue(formData, "notes");

  if (!entryId) {
    return { status: "error", message: "Ledger entry is required." };
  }

  if (!reference) {
    return {
      status: "error",
      message: "A payment / filing reference is required.",
      fieldErrors: { reference: "Enter the BIR / NIB / Health reference." },
    };
  }

  let paidFiledAt = new Date();
  if (paidFiledOn) {
    const parsed = new Date(`${paidFiledOn}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return {
        status: "error",
        message: "Paid / filed date is invalid.",
        fieldErrors: { paidFiledOn: "Use a valid date." },
      };
    }
    paidFiledAt = parsed;
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const entry = await loadLedgerEntry(entryId, organization.id);
  if (!entry) {
    return { status: "error", message: "Remittance ledger entry not found." };
  }

  if (!canMarkRemittancePaidFiled(entry.status)) {
    return {
      status: "error",
      message: `${entry.agency} remittance is already paid / filed.`,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const agency = entry.agency as StatutoryRemittanceAgencyCode;

  await prisma.$transaction(async (transaction) => {
    const wasDue = entry.status === "DUE";
    await transaction.statutoryRemittanceLedgerEntry.update({
      where: { id: entry.id },
      data: {
        status: "PAID_FILED",
        reference,
        notes: notes || null,
        paidFiledAt,
        paidFiledByUserId: actor.actor.userId,
        ...(wasDue
          ? {
              preparedAt: paidFiledAt,
              preparedByUserId: actor.actor.userId,
            }
          : {}),
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "StatutoryRemittanceLedgerEntry",
        entityId: entry.id,
        description: `Marked ${agency} remittance paid/filed for ${entry.payrollPeriod.periodKey} (ref ${reference}).`,
        oldValues: { status: entry.status, reference: entry.reference },
        newValues: {
          status: "PAID_FILED",
          reference,
          paidFiledAt: paidFiledAt.toISOString(),
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidateRemittancePaths(entry.payrollPeriod.periodKey);
  return {
    status: "success",
    message: `${agency} remittance marked paid / filed.`,
  };
}
