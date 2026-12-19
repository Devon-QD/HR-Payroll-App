"use server";

/**
 * Settings → Statutory rates → Overtime: add, change and delete dated
 * overtime rules. Saving changes no pay figure on its own; pay runs use the
 * rules for hours worked.
 */
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import {
  OVERTIME_SETTING_CODE,
  checkOvertimeVersion,
  type OvertimeVersion,
} from "@/src/modules/payroll/lib/overtime-rules";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

type Result = { ok: boolean; message: string };

async function saveVersions(change: (versions: OvertimeVersion[]) => OvertimeVersion[] | string, describe: string): Promise<Result> {
  const gate = await requireActor("payroll.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const organization = await resolvePayrollOrganization({ actorUserId: gate.actor.userId });
  const { versions: before } = await getOvertimeRules(organization.id);
  const next = change(before);
  if (typeof next === "string") return { ok: false, message: next };
  const versions = [...next].sort((a, b) => a.from.localeCompare(b.from));
  const metadata = await getAuditRequestMetadata();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: organization.id, settingCode: OVERTIME_SETTING_CODE } },
      select: { id: true },
    });
    const value = { versions };
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, status: "ACTIVE" } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: organization.id,
          settingCode: OVERTIME_SETTING_CODE,
          moduleKey: "payroll",
          name: "Overtime",
          description: "When overtime applies and what it pays, by the date it applies.",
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
      entityId: OVERTIME_SETTING_CODE,
      description: describe,
      oldValues: { versions: before },
      newValues: { versions },
    });
  });
  revalidatePath("/payroll/settings/overtime");
  revalidatePath("/payroll", "layout");
  return { ok: true, message: describe };
}

/** Adds a version, or replaces the one that started on `originalFrom`. */
export async function saveOvertimeVersion(input: { originalFrom: string | null; version: unknown }): Promise<Result> {
  const checked = checkOvertimeVersion(input?.version);
  if (!checked.ok) return checked;
  const version = checked.version;
  const originalFrom = typeof input?.originalFrom === "string" ? input.originalFrom : null;
  return saveVersions(
    (versions) => {
      if (originalFrom && !versions.some((row) => row.from === originalFrom)) return "Those rules are not on the list any more. Reload the page.";
      const others = versions.filter((row) => row.from !== originalFrom);
      if (others.some((row) => row.from === version.from)) return "Rules already start on that date. Change those instead, or pick another date.";
      return [...others, version];
    },
    `Overtime rules from ${version.from} saved.`,
  );
}

export async function deleteOvertimeVersion(input: { from: string }): Promise<Result> {
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };
  const from = typeof input?.from === "string" ? input.from : "";
  return saveVersions((versions) => {
    if (!versions.some((row) => row.from === from)) return "Those rules are not on the list any more.";
    return versions.filter((row) => row.from !== from);
  }, `Overtime rules from ${from} deleted.`);
}
