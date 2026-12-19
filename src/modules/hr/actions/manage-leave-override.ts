"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { LeaveBalanceTransactionType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { employeeOwnedInOrg } from "@/src/modules/auth/lib/tenant-scope";
import { getKeptDaysByBalance } from "@/src/modules/hr/data/get-kept-leave";
import { planLeaveMove, validateOverrideText } from "@/src/modules/hr/lib/leave-rules";

export type LeaveOverrideFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

/** Ledger rows an override posts carry this reference, so delete can reverse them. */
const OVERRIDE_REFERENCE_TYPE = "LeaveOverride";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function refresh(employeeId: string) {
  revalidatePath("/people/leave/balances");
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/people/leave");
  revalidatePath("/me/leave");
}

const decimal = (value: number) => new Prisma.Decimal(value.toFixed(2));

/**
 * Record an exception to the leave rules, with its reason and authority:
 * - MOVE_TO_CONTRACT: days from one contract or leave year may be taken in
 *   another (posted as adjustments on both balances).
 * - WAIVE_WAITING_PERIOD: the person may take this leave before the
 *   waiting period of the contract ends.
 */
export async function recordLeaveOverride(
  _previous: LeaveOverrideFormState,
  formData: FormData,
): Promise<LeaveOverrideFormState> {
  const actor = await requireActor("leave.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await requireSessionOrganizationId();

  const employeeId = text(formData, "employeeId");
  const kind = text(formData, "kind");
  const reason = text(formData, "reason");
  const authority = text(formData, "authority");
  const fieldErrors = validateOverrideText({ reason, authority });

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: { id: true, employeeNumber: true, firstName: true, lastName: true },
  });
  if (!employee) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  const who = `${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}`;
  const metadata = await getAuditRequestMetadata(formData);

  if (kind === "WAIVE_WAITING_PERIOD") {
    const contractId = text(formData, "contractId");
    const leaveTypeId = text(formData, "leaveTypeId");
    const contract = await prisma.employmentContract.findFirst({
      where: { id: contractId, employeeId, ...employeeOwnedInOrg(organizationId) },
      select: { id: true },
    });
    const leaveType = await prisma.leaveType.findFirst({
      where: { id: leaveTypeId, organizationId },
      select: { id: true, name: true },
    });
    if (!contract || !leaveType) return { status: "error", message: "Choose the contract and leave type." };
    if (Object.keys(fieldErrors).length > 0) {
      return { status: "error", message: "Give the reason and the authority.", fieldErrors };
    }
    const already = await prisma.leaveOverride.findFirst({
      where: { contractId, leaveTypeId, kind: "WAIVE_WAITING_PERIOD" },
      select: { id: true },
    });
    if (already) return { status: "error", message: `The ${leaveType.name.toLowerCase()} waiting period is already waived for this contract.` };

    await prisma.$transaction(async (tx) => {
      const override = await tx.leaveOverride.create({
        data: {
          organizationId,
          employeeId,
          leaveTypeId,
          kind: "WAIVE_WAITING_PERIOD",
          contractId,
          reason,
          authority,
          recordedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "LeaveOverride",
        entityId: override.id,
        description: `Waived the ${leaveType.name} waiting period for ${who}. Authority: ${authority}.`,
        newValues: { kind, contractId, leaveTypeId, reason, authority },
        ...metadata,
      });
    });
    refresh(employeeId);
    return { status: "success", message: `${leaveType.name} can now be taken before the waiting period ends.` };
  }

  if (kind === "KEEP_AT_CONTRACT_END") {
    const balanceId = text(formData, "balanceId");
    const quantity = Number(text(formData, "quantity"));
    const balance = balanceId
      ? await prisma.employeeLeaveBalance.findFirst({
          where: { id: balanceId, employeeId, supersededAt: null, employee: { organizationId } },
          select: {
            id: true,
            contractId: true,
            leaveTypeId: true,
            availableBalance: true,
            leaveType: { select: { name: true } },
          },
        })
      : null;
    if (!balance) fieldErrors.balanceId = "Choose the leave to keep.";
    if (!Number.isFinite(quantity) || quantity <= 0) fieldErrors.quantity = "Enter the days approved.";
    const keptAlready = balance ? (await getKeptDaysByBalance([balance.id])).get(balance.id) ?? 0 : 0;
    const available = balance ? Number(balance.availableBalance.toString()) : 0;
    if (balance && Number.isFinite(quantity) && quantity > 0 && quantity > available - keptAlready + 0.0001) {
      fieldErrors.quantity = `At most ${Math.max(0, Number((available - keptAlready).toFixed(2)))} days are unused and not kept already.`;
    }
    if (Object.keys(fieldErrors).length > 0 || !balance) {
      return { status: "error", message: "Check the highlighted fields.", fieldErrors };
    }
    const days = Number(quantity.toFixed(2));
    await prisma.$transaction(async (tx) => {
      const override = await tx.leaveOverride.create({
        data: {
          organizationId,
          employeeId,
          leaveTypeId: balance.leaveTypeId,
          kind: "KEEP_AT_CONTRACT_END",
          contractId: balance.contractId,
          fromBalanceId: balance.id,
          quantity: decimal(days),
          reason,
          authority,
          recordedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "LeaveOverride",
        entityId: override.id,
        description: `Kept ${days} ${balance.leaveType.name.toLowerCase()} day(s) for ${who} on outside approval. Authority: ${authority}.`,
        newValues: { kind, balanceId: balance.id, quantity: days, reason, authority },
        ...metadata,
      });
    });
    refresh(employeeId);
    return {
      status: "success",
      message: `${days} ${balance.leaveType.name.toLowerCase()} day(s) kept. They are no longer warned about; when the next contract starts, move them with "Take leave in another contract".`,
    };
  }

  if (kind !== "MOVE_TO_CONTRACT") return { status: "error", message: "Choose what the override does." };

  const fromBalanceId = text(formData, "fromBalanceId");
  const toBalanceId = text(formData, "toBalanceId");
  if (!fromBalanceId) fieldErrors.fromBalanceId = "Choose where the days come from.";
  if (!toBalanceId) fieldErrors.toBalanceId = "Choose where the days can be taken.";
  if (fromBalanceId && fromBalanceId === toBalanceId) fieldErrors.toBalanceId = "Choose a different contract or year.";

  const balanceSelect = {
    id: true,
    contractId: true,
    leaveTypeId: true,
    cycleStart: true,
    cycleEnd: true,
    adjustments: true,
    expired: true,
    availableBalance: true,
    leaveType: { select: { name: true } },
    contract: { select: { isCurrent: true, status: true } },
  } as const;
  const [from, to] = await Promise.all([
    fromBalanceId
      ? prisma.employeeLeaveBalance.findFirst({
          where: { id: fromBalanceId, employeeId, supersededAt: null, ...employeeOwnedInOrg(organizationId) },
          select: balanceSelect,
        })
      : null,
    toBalanceId
      ? prisma.employeeLeaveBalance.findFirst({
          where: { id: toBalanceId, employeeId, supersededAt: null, ...employeeOwnedInOrg(organizationId) },
          select: balanceSelect,
        })
      : null,
  ]);
  if (fromBalanceId && !from) fieldErrors.fromBalanceId = "We couldn't find this balance. It may have been deleted — refresh the page.";
  if (toBalanceId && !to) fieldErrors.toBalanceId = "We couldn't find this balance. It may have been deleted — refresh the page.";
  if (from && to && from.leaveTypeId !== to.leaveTypeId) {
    fieldErrors.toBalanceId = "Days can only move to the same kind of leave.";
  }
  if (to && !(to.contract.isCurrent && to.contract.status === "ACTIVE")) {
    fieldErrors.toBalanceId = "Days can only be moved to a contract that is still running.";
  }

  const plan =
    from != null
      ? planLeaveMove({
          quantity: Number(text(formData, "quantity")),
          sourceAvailable: Number(from.availableBalance.toString()),
          sourceLost: Number(from.expired.toString()),
        })
      : null;
  if (plan && !plan.ok) fieldErrors.quantity = plan.message;

  if (Object.keys(fieldErrors).length > 0 || !from || !to || !plan || !plan.ok) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  const period = (balance: { cycleStart: Date; cycleEnd: Date }) =>
    `${balance.cycleStart.toISOString().slice(0, 10)} – ${balance.cycleEnd.toISOString().slice(0, 10)}`;

  try {
    await prisma.$transaction(async (tx) => {
      // Both balances must be as read: a request or another override in
      // between would make the figures wrong.
      const fresh = await tx.employeeLeaveBalance.findMany({
        where: { id: { in: [from.id, to.id] } },
        select: { id: true, availableBalance: true },
      });
      for (const row of fresh) {
        const was = row.id === from.id ? from : to;
        if (!row.availableBalance.equals(was.availableBalance)) {
          throw new Error("A leave balance changed while you were working. Refresh and try again.");
        }
      }

      const override = await tx.leaveOverride.create({
        data: {
          organizationId,
          employeeId,
          leaveTypeId: from.leaveTypeId,
          kind: "MOVE_TO_CONTRACT",
          contractId: to.contractId,
          fromBalanceId: from.id,
          toBalanceId: to.id,
          quantity: decimal(plan.quantity),
          takenOffSource: decimal(plan.takenOffSource),
          reason,
          authority,
          recordedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });

      const description = `Override: ${plan.quantity} day(s) of ${from.leaveType.name} from ${period(from)} may be taken in ${period(to)}. Authority: ${authority}.`;

      const fromAvailable = from.availableBalance.minus(decimal(plan.takenOffSource));
      await tx.employeeLeaveBalance.update({
        where: { id: from.id },
        data: {
          adjustments: from.adjustments.minus(decimal(plan.takenOffSource)),
          // Days restored from what was lost are no longer lost.
          expired: from.expired.minus(decimal(plan.restoredFromLost)),
          availableBalance: fromAvailable,
          lastCalculatedAt: new Date(),
        },
      });
      if (plan.takenOffSource > 0) {
        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId,
            contractId: from.contractId,
            leaveTypeId: from.leaveTypeId,
            leaveBalanceId: from.id,
            transactionType: LeaveBalanceTransactionType.ADJUSTMENT,
            quantity: decimal(-plan.takenOffSource),
            balanceBefore: from.availableBalance,
            balanceAfter: fromAvailable,
            effectiveDate: new Date(),
            referenceType: OVERRIDE_REFERENCE_TYPE,
            referenceId: override.id,
            description,
            createdByUserId: actor.actor.userId,
          },
        });
      }

      const toAvailable = to.availableBalance.plus(decimal(plan.quantity));
      await tx.employeeLeaveBalance.update({
        where: { id: to.id },
        data: {
          adjustments: to.adjustments.plus(decimal(plan.quantity)),
          availableBalance: toAvailable,
          lastCalculatedAt: new Date(),
        },
      });
      await tx.leaveBalanceTransaction.create({
        data: {
          employeeId,
          contractId: to.contractId,
          leaveTypeId: to.leaveTypeId,
          leaveBalanceId: to.id,
          transactionType: LeaveBalanceTransactionType.ADJUSTMENT,
          quantity: decimal(plan.quantity),
          balanceBefore: to.availableBalance,
          balanceAfter: toAvailable,
          effectiveDate: new Date(),
          referenceType: OVERRIDE_REFERENCE_TYPE,
          referenceId: override.id,
          description,
          createdByUserId: actor.actor.userId,
        },
      });

      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "LeaveOverride",
        entityId: override.id,
        description: `${description} (${who})`,
        newValues: {
          kind,
          fromBalanceId: from.id,
          toBalanceId: to.id,
          quantity: plan.quantity,
          takenOffSource: plan.takenOffSource,
          restoredFromLost: plan.restoredFromLost,
          reason,
          authority,
        },
        ...metadata,
      });
    });
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: error instanceof Error ? error.message : "Could not record the override." };
  }

  refresh(employeeId);
  return { status: "success", message: `${plan.quantity} day(s) of ${from.leaveType.name} can now be taken in ${period(to)}.` };
}

/** Correct the reason or authority of an override. The days do not change. */
export async function updateLeaveOverrideText(
  _previous: LeaveOverrideFormState,
  formData: FormData,
): Promise<LeaveOverrideFormState> {
  const actor = await requireActor("leave.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await requireSessionOrganizationId();
  const id = text(formData, "overrideId");
  const reason = text(formData, "reason");
  const authority = text(formData, "authority");
  const fieldErrors = validateOverrideText({ reason, authority });
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Give the reason and the authority.", fieldErrors };
  }
  const existing = await prisma.leaveOverride.findFirst({
    where: { id, organizationId },
    select: { id: true, employeeId: true, reason: true, authority: true },
  });
  if (!existing) return { status: "error", message: "We couldn't find this override. It may have been deleted — refresh the page." };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.leaveOverride.update({ where: { id }, data: { reason, authority } });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "LeaveOverride",
      entityId: id,
      description: "Corrected the reason or authority of a leave override.",
      oldValues: { reason: existing.reason, authority: existing.authority },
      newValues: { reason, authority },
      ...metadata,
    });
  });
  refresh(existing.employeeId);
  return { status: "success", message: "Override updated." };
}

/**
 * Delete an override. A move is reversed (the days go back where they came
 * from); refused when the moved days have already been booked or taken.
 */
export async function deleteLeaveOverride(
  _previous: LeaveOverrideFormState,
  formData: FormData,
): Promise<LeaveOverrideFormState> {
  const actor = await requireActor("leave.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const organizationId = await requireSessionOrganizationId();
  const id = text(formData, "overrideId");
  const existing = await prisma.leaveOverride.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      kind: true,
      employeeId: true,
      fromBalanceId: true,
      toBalanceId: true,
      quantity: true,
      takenOffSource: true,
      reason: true,
      authority: true,
      leaveType: { select: { name: true } },
    },
  });
  if (!existing) return { status: "error", message: "We couldn't find this override. It may have been deleted — refresh the page." };
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      if (existing.kind === "MOVE_TO_CONTRACT" && existing.quantity) {
        const quantity = existing.quantity;
        const takenOff = existing.takenOffSource ?? new Prisma.Decimal(0);
        const restored = quantity.minus(takenOff);
        const to = existing.toBalanceId
          ? await tx.employeeLeaveBalance.findUnique({
              where: { id: existing.toBalanceId },
              select: { id: true, contractId: true, leaveTypeId: true, adjustments: true, availableBalance: true },
            })
          : null;
        if (to) {
          if (to.availableBalance.lessThan(quantity)) {
            throw new Error(
              `Some of the ${quantity.toString()} moved day(s) are already booked or taken, so the override cannot be deleted. Cancel that leave first.`,
            );
          }
          const after = to.availableBalance.minus(quantity);
          await tx.employeeLeaveBalance.update({
            where: { id: to.id },
            data: { adjustments: to.adjustments.minus(quantity), availableBalance: after, lastCalculatedAt: new Date() },
          });
          await tx.leaveBalanceTransaction.create({
            data: {
              employeeId: existing.employeeId,
              contractId: to.contractId,
              leaveTypeId: to.leaveTypeId,
              leaveBalanceId: to.id,
              transactionType: LeaveBalanceTransactionType.REVERSAL,
              quantity: quantity.negated(),
              balanceBefore: to.availableBalance,
              balanceAfter: after,
              effectiveDate: new Date(),
              referenceType: OVERRIDE_REFERENCE_TYPE,
              referenceId: existing.id,
              description: `Override deleted: ${quantity.toString()} moved day(s) of ${existing.leaveType.name} taken back.`,
              createdByUserId: actor.actor.userId,
            },
          });
        }
        const from = existing.fromBalanceId
          ? await tx.employeeLeaveBalance.findUnique({
              where: { id: existing.fromBalanceId },
              select: {
                id: true,
                contractId: true,
                leaveTypeId: true,
                adjustments: true,
                expired: true,
                availableBalance: true,
              },
            })
          : null;
        if (from) {
          const after = from.availableBalance.plus(takenOff);
          await tx.employeeLeaveBalance.update({
            where: { id: from.id },
            data: {
              adjustments: from.adjustments.plus(takenOff),
              expired: from.expired.plus(restored),
              availableBalance: after,
              lastCalculatedAt: new Date(),
            },
          });
          if (!takenOff.isZero()) {
            await tx.leaveBalanceTransaction.create({
              data: {
                employeeId: existing.employeeId,
                contractId: from.contractId,
                leaveTypeId: from.leaveTypeId,
                leaveBalanceId: from.id,
                transactionType: LeaveBalanceTransactionType.REVERSAL,
                quantity: takenOff,
                balanceBefore: from.availableBalance,
                balanceAfter: after,
                effectiveDate: new Date(),
                referenceType: OVERRIDE_REFERENCE_TYPE,
                referenceId: existing.id,
                description: `Override deleted: ${takenOff.toString()} day(s) of ${existing.leaveType.name} given back.`,
                createdByUserId: actor.actor.userId,
              },
            });
          }
        }
      }

      await tx.leaveOverride.delete({ where: { id: existing.id } });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "LeaveOverride",
        entityId: existing.id,
        description: `Deleted a ${existing.leaveType.name} leave override.`,
        oldValues: {
          kind: existing.kind,
          quantity: existing.quantity?.toString() ?? null,
          reason: existing.reason,
          authority: existing.authority,
        },
        ...metadata,
      });
    });
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: error instanceof Error ? error.message : "Could not delete the override." };
  }

  refresh(existing.employeeId);
  return { status: "success", message: "Override deleted." };
}
