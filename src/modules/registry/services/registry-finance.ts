import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { canSeeRecord, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { REGISTRY_SETTING_CODE, parseRegistrySettings, type CeilingPolicy } from "@/src/modules/registry/lib/registry-rules";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * Financial authorisation tracking (R4c). A reference with an approved
 * amount (a Board decision, a ministerial approval…) is a ceiling. Against it:
 *  - commitments: approved requisitions it AUTHORISES (a link from it to them),
 *    less what has been spent against each, never below zero;
 *  - spend: money recorded against it, by hand (RECORDED) or matched to a
 *    finance payment (RECONCILED). Spend against one of its requisitions
 *    reduces that commitment, so nothing is counted twice.
 *  available = approved − spent − outstanding commitments.
 * The app has no general ledger, so every figure says where it came from.
 */

type Db = Prisma.TransactionClient | typeof prisma;
type Meta = Partial<AuditRequestMetadata>;

const ZERO = new Prisma.Decimal(0);
const max0 = (value: Prisma.Decimal) => (value.isNegative() ? ZERO : value);

export type FundsRequisition = {
  recordId: string;
  reference: string | null;
  subject: string;
  status: string;
  total: string;
  spent: string;
  outstanding: string;
};

export type FundsExpenditure = {
  id: string;
  amount: string;
  spentOn: Date;
  description: string;
  paymentReference: string | null;
  status: string;
  requisitionRecordId: string | null;
  requisitionReference: string | null;
};

export type FundsSummary = {
  currency: string;
  approved: string | null;
  estimated: string | null;
  spent: string;
  spentReconciled: string;
  spentRecorded: string;
  committed: string;
  /** Requisitions submitted but not yet approved (shown, not counted). */
  pending: string;
  available: string | null;
  requisitions: FundsRequisition[];
  expenditures: FundsExpenditure[];
};

/** Requisitions an authority covers: it AUTHORISES them through a live link. */
async function coveredRequisitions(db: Db, organizationId: string, authorityRecordId: string) {
  const links = await db.registryLink.findMany({
    where: { organizationId, recordId: authorityRecordId, relation: "AUTHORISES", targetType: "REGISTRY_RECORD", removedAt: null },
    select: { targetId: true },
  });
  if (links.length === 0) return [];
  return db.registryRequisition.findMany({
    where: { organizationId, recordId: { in: links.map((row) => row.targetId) }, record: { deletedAt: null } },
    select: {
      recordId: true,
      status: true,
      totalAmount: true,
      currency: true,
      record: { select: { referenceNumber: true, subject: true, organizationId: true, createdByUserId: true, departmentId: true, confidentiality: true } },
    },
  });
}

/**
 * The funds position of an authority. With a viewer, requisitions they could
 * not open still count in the totals but show as "Restricted".
 */
export async function getFunds(
  db: Db,
  organizationId: string,
  authorityRecordId: string,
  viewer?: RegistryViewer,
): Promise<FundsSummary | null> {
  const record = await db.registryRecord.findFirst({
    where: { id: authorityRecordId, organizationId },
    select: { approvedAmount: true, estimatedAmount: true, currency: true, organization: { select: { defaultCurrency: true } } },
  });
  if (!record) return null;
  const [requisitions, expenditures] = await Promise.all([
    coveredRequisitions(db, organizationId, authorityRecordId),
    db.registryExpenditure.findMany({
      where: { organizationId, authorityRecordId, removedAt: null },
      orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }],
    }),
  ]);
  if (record.approvedAmount == null && requisitions.length === 0 && expenditures.length === 0) return null;

  const spentOn = new Map<string, Prisma.Decimal>();
  let spent = ZERO;
  let reconciled = ZERO;
  for (const row of expenditures) {
    spent = spent.plus(row.amount);
    if (row.status === "RECONCILED") reconciled = reconciled.plus(row.amount);
    if (row.requisitionRecordId) spentOn.set(row.requisitionRecordId, (spentOn.get(row.requisitionRecordId) ?? ZERO).plus(row.amount));
  }
  let committed = ZERO;
  let pending = ZERO;
  const rows: FundsRequisition[] = requisitions.map((row) => {
    const against = spentOn.get(row.recordId) ?? ZERO;
    const outstanding = row.status === "APPROVED" ? max0(row.totalAmount.minus(against)) : ZERO;
    committed = committed.plus(outstanding);
    if (row.status === "SUBMITTED") pending = pending.plus(row.totalAmount);
    return {
      recordId: row.recordId,
      reference: !viewer || canSeeRecord(viewer, row.record) ? row.record.referenceNumber : null,
      subject: !viewer || canSeeRecord(viewer, row.record) ? row.record.subject : "Restricted record",
      status: row.status,
      total: row.totalAmount.toFixed(2),
      spent: against.toFixed(2),
      outstanding: outstanding.toFixed(2),
    };
  });
  return {
    currency: record.currency ?? requisitions[0]?.currency ?? record.organization.defaultCurrency,
    approved: record.approvedAmount?.toFixed(2) ?? null,
    estimated: record.estimatedAmount?.toFixed(2) ?? null,
    spent: spent.toFixed(2),
    spentReconciled: reconciled.toFixed(2),
    spentRecorded: spent.minus(reconciled).toFixed(2),
    committed: committed.toFixed(2),
    pending: pending.toFixed(2),
    available: record.approvedAmount ? record.approvedAmount.minus(spent).minus(committed).toFixed(2) : null,
    requisitions: rows,
    expenditures: expenditures.map((row) => ({
      id: row.id,
      amount: row.amount.toFixed(2),
      spentOn: row.spentOn,
      description: row.description,
      paymentReference: row.paymentReference,
      status: row.status,
      requisitionRecordId: row.requisitionRecordId,
      // Only as shown for the requisitions above (null where restricted).
      requisitionReference: row.requisitionRecordId ? (rows.find((req) => req.recordId === row.requisitionRecordId)?.reference ?? null) : null,
    })),
  };
}

export async function ceilingPolicy(db: Db, organizationId: string): Promise<CeilingPolicy> {
  const row = await db.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: REGISTRY_SETTING_CODE } },
    select: { value: true },
  });
  return parseRegistrySettings(row?.value).ceiling;
}

/**
 * What approving this requisition would do to the ceilings that cover it:
 * one message per authority it would take past its approved amount.
 */
export async function ceilingBreaches(db: Db, organizationId: string, requisitionRecordId: string): Promise<string[]> {
  const requisition = await db.registryRequisition.findFirst({
    where: { organizationId, recordId: requisitionRecordId },
    select: { totalAmount: true, status: true },
  });
  if (!requisition) return [];
  const authorities = await db.registryLink.findMany({
    where: { organizationId, targetType: "REGISTRY_RECORD", targetId: requisitionRecordId, relation: "AUTHORISES", removedAt: null },
    select: { recordId: true, record: { select: { referenceNumber: true, deletedAt: true } } },
  });
  const messages: string[] = [];
  for (const authority of authorities) {
    if (authority.record.deletedAt) continue;
    const funds = await getFunds(db, organizationId, authority.recordId);
    if (!funds || funds.available == null) continue;
    // Already counted when approved; otherwise it would be added now.
    const adds = requisition.status === "APPROVED" ? ZERO : requisition.totalAmount;
    const after = new Prisma.Decimal(funds.available).minus(adds);
    if (after.isNegative()) {
      const name = authority.record.referenceNumber ?? "The authorising reference";
      messages.push(
        requisition.status === "APPROVED"
          ? `${name} is now over its approved amount by ${funds.currency} ${after.abs().toFixed(2)}.`
          : `${name} would be exceeded by ${funds.currency} ${after.abs().toFixed(2)} (available ${funds.currency} ${funds.available}).`,
      );
    }
  }
  return messages;
}

export type ExpenditureInput = {
  amount: string;
  spentOn: string;
  description: string;
  paymentReference: string | null;
  reconciled: boolean;
  requisitionRecordId: string | null;
};

function money(raw: string): Prisma.Decimal {
  const clean = raw.replaceAll(",", "").trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(clean)) throw new RegistryError("Enter the amount as a number, e.g. 1250.00.");
  const value = new Prisma.Decimal(clean);
  if (value.lte(0)) throw new RegistryError("The amount must be more than zero.");
  return value;
}

async function authorityFor(viewer: RegistryViewer, recordId: string) {
  if (!viewer.canEdit && !viewer.canManage) throw new RegistryError("You don't have access to record spending. Ask an administrator if you need it.");
  const record = await prisma.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId, deletedAt: null },
    select: { id: true, referenceNumber: true, approvedAmount: true, legalHold: true },
  });
  if (!record) throw new RegistryError("We couldn't find this reference. It may have been deleted — refresh the page.");
  return record;
}

/** Records money spent under an authority; warns or refuses past the ceiling as configured. */
export async function addExpenditure(viewer: RegistryViewer, recordId: string, input: ExpenditureInput, meta: Meta): Promise<string[]> {
  const record = await authorityFor(viewer, recordId);
  const amount = money(input.amount);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.spentOn)) throw new RegistryError("Enter the date it was spent.");
  const description = input.description.trim().slice(0, 300);
  if (description.length < 3) throw new RegistryError("Say what the money was spent on.");
  if (input.reconciled && !input.paymentReference?.trim()) {
    throw new RegistryError("Give the payment or voucher reference it was reconciled to.");
  }
  if (input.requisitionRecordId) {
    const covered = await coveredRequisitions(prisma, viewer.organizationId, recordId);
    if (!covered.some((row) => row.recordId === input.requisitionRecordId)) {
      throw new RegistryError("That requisition is not authorised by this reference.");
    }
  }
  const funds = await getFunds(prisma, viewer.organizationId, recordId);
  const warnings: string[] = [];
  if (funds?.available != null) {
    // Spend against an approved requisition was already counted as its commitment.
    const commitmentLeft = input.requisitionRecordId
      ? new Prisma.Decimal(funds.requisitions.find((row) => row.recordId === input.requisitionRecordId)?.outstanding ?? "0")
      : ZERO;
    const extra = max0(amount.minus(commitmentLeft));
    const after = new Prisma.Decimal(funds.available).minus(extra);
    if (after.isNegative()) {
      const message = `This takes ${record.referenceNumber ?? "the reference"} over its approved amount by ${funds.currency} ${after.abs().toFixed(2)}.`;
      if ((await ceilingPolicy(prisma, viewer.organizationId)) === "BLOCK") throw new RegistryError(message);
      warnings.push(message);
    }
  }
  await prisma.$transaction(async (tx) => {
    const row = await tx.registryExpenditure.create({
      data: {
        organizationId: viewer.organizationId,
        authorityRecordId: recordId,
        requisitionRecordId: input.requisitionRecordId,
        amount,
        spentOn: new Date(`${input.spentOn}T00:00:00Z`),
        description,
        paymentReference: input.paymentReference?.trim().slice(0, 80) || null,
        status: input.reconciled ? "RECONCILED" : "RECORDED",
        createdByUserId: viewer.userId,
      },
    });
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId,
        kind: "EXPENDITURE_RECORDED",
        message: `Spending recorded: ${amount.toFixed(2)} — ${description}${input.reconciled ? " (reconciled)" : ""}`,
        newValue: row.id,
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "CREATE",
      entityType: "RegistryExpenditure",
      entityId: row.id,
      description: `Recorded ${amount.toFixed(2)} spent under ${record.referenceNumber ?? recordId}${warnings.length ? " (over the approved amount)" : ""}`,
      newValues: { amount: amount.toFixed(2), description, status: row.status, requisitionRecordId: input.requisitionRecordId },
    });
  });
  return warnings;
}

/** Takes a spending entry out of the totals (the row is kept). */
export async function removeExpenditure(viewer: RegistryViewer, recordId: string, expenditureId: string, reason: string, meta: Meta): Promise<void> {
  await authorityFor(viewer, recordId);
  const why = reason.trim();
  if (why.length < 3) throw new RegistryError("Say why the entry is being removed.");
  await prisma.$transaction(async (tx) => {
    const removed = await tx.registryExpenditure.updateMany({
      where: { id: expenditureId, organizationId: viewer.organizationId, authorityRecordId: recordId, removedAt: null },
      data: { removedAt: new Date(), removedByUserId: viewer.userId },
    });
    if (removed.count !== 1) throw new RegistryError("We couldn't find this entry. It may have been deleted — refresh the page.");
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId,
        kind: "EXPENDITURE_REMOVED",
        message: `Spending entry removed: ${why}`,
        newValue: expenditureId,
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "DELETE",
      entityType: "RegistryExpenditure",
      entityId: expenditureId,
      description: `Removed a spending entry: ${why}`,
    });
  });
}
