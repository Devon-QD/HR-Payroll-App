"use server";

/**
 * Pay engine step 4: the organisation's dated minimum wage (Settings →
 * Statutory rates → Minimum wage). It is used only to check pay; it never
 * changes a figure, so saving recalculates nothing.
 */
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getMinimumWageRates } from "@/src/modules/payroll/data/get-pay-run-problems";
import { MINIMUM_WAGE_SETTING_CODE, normalizeMinimumWageRates, type MinimumWageRate } from "@/src/modules/payroll/lib/minimum-wage";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

type Result = { ok: boolean; message: string };

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function saveRates(change: (rates: MinimumWageRate[]) => MinimumWageRate[] | string, describe: string): Promise<Result> {
  const gate = await requireActor("payroll.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const organization = await resolvePayrollOrganization({ actorUserId: gate.actor.userId });
  const { rates: before } = await getMinimumWageRates(organization.id);
  const next = change(before);
  if (typeof next === "string") return { ok: false, message: next };
  const rates = normalizeMinimumWageRates(next);
  const metadata = await getAuditRequestMetadata();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: organization.id, settingCode: MINIMUM_WAGE_SETTING_CODE } },
      select: { id: true },
    });
    const value = { rates };
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, status: "ACTIVE" } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: organization.id,
          settingCode: MINIMUM_WAGE_SETTING_CODE,
          moduleKey: "payroll",
          name: "Minimum wage",
          description: "National minimum wage per hour, by the date it applies. Used to check pay.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...metadata,
      userId: gate.actor.userId,
      organizationId: organization.id,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: MINIMUM_WAGE_SETTING_CODE,
      description: describe,
      oldValues: { rates: before },
      newValues: { rates },
    });
  });
  revalidatePath("/payroll/settings/minimum-wage");
  revalidatePath("/payroll", "layout");
  return { ok: true, message: describe };
}

export async function saveMinimumWageRate(input: { from: string; hourly: string; source: string }): Promise<Result> {
  const from = text(input?.from, 10);
  const hourly = Number(text(input?.hourly, 20).replaceAll(",", ""));
  const source = text(input?.source);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { ok: false, message: "Enter the date it applies from." };
  if (!Number.isFinite(hourly) || hourly <= 0) return { ok: false, message: "Enter the rate per hour, more than 0." };
  return saveRates(
    (rates) => [...rates.filter((rate) => rate.from !== from), { from, hourly, source: source || null }],
    `Minimum wage ${hourly.toFixed(2)} an hour from ${from} saved.`,
  );
}

export async function deleteMinimumWageRate(input: { from: string }): Promise<Result> {
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };
  const from = text(input?.from, 10);
  return saveRates((rates) => {
    if (!rates.some((rate) => rate.from === from)) return "That rate is not on the list any more.";
    return rates.filter((rate) => rate.from !== from);
  }, `Minimum wage from ${from} deleted.`);
}
