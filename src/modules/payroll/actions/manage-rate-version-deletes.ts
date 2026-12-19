"use server";

/**
 * Delete a dated rate version saved by mistake: NIS classes, NIS Class Z,
 * NIS eligibility, Health Surcharge or a Gratuity policy. Mirrors the
 * minimum wage / pay rules delete, with one extra rule: a version a posted
 * pay run used (or an approved / paid gratuity settlement used) stays, and
 * the person adds a new version instead.
 */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  getRateVersionUsage,
  isRateVersionKind,
  RATE_VERSION_LIST_PATH,
  RATE_VERSION_NOUN,
  type RateVersionKind,
} from "@/src/modules/payroll/data/rate-version-usage";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  recalculateAfterTaxChange,
  taxYearForEffectiveFrom,
} from "@/src/modules/payroll/services/recalculate-after-tax-change";

export type DeleteRateVersionResult = {
  ok: boolean;
  message: string;
  /** Where to go after a delete (the version's list page). */
  redirectTo?: string;
};

const ENTITY_TYPE: Record<RateVersionKind, string> = {
  nisClasses: "NisEarningsClass",
  nisClassZ: "NisClassZRate",
  nisEligibility: "NisEligibilityConfig",
  health: "HealthSurchargeConfig",
  gratuityPolicy: "GratuityPolicy",
};

export async function deleteRateVersion(input: {
  kind: string;
  key: string;
}): Promise<DeleteRateVersionResult> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) return { ok: false, message: actor.message };

  const kind = input?.kind;
  const key = typeof input?.key === "string" ? input.key.trim() : "";
  if (!isRateVersionKind(kind) || !key) {
    return { ok: false, message: "Choose a version to delete." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const deletion = await assertRecordDeletionAllowed(organization.id);
  if (!deletion.ok) return { ok: false, message: deletion.message };

  const usage = await getRateVersionUsage(organization.id, kind, key);
  if (!usage.version) {
    return { ok: false, message: usage.blockedReason ?? "That version is not on the list any more." };
  }
  if (usage.blockedReason) {
    return { ok: false, message: usage.blockedReason };
  }

  const version = usage.version;
  const fromKey = version.effectiveFrom.toISOString().slice(0, 10);
  const metadata = await getAuditRequestMetadata();

  try {
    await prisma.$transaction(async (tx) => {
      let removed = 0;
      switch (kind) {
        case "nisClasses":
          removed = (
            await tx.nisEarningsClass.deleteMany({
              where: { organizationId: organization.id, effectiveFrom: version.effectiveFrom },
            })
          ).count;
          break;
        case "nisClassZ":
          removed = (
            await tx.nisClassZRate.deleteMany({
              where: { organizationId: organization.id, effectiveFrom: version.effectiveFrom },
            })
          ).count;
          break;
        case "nisEligibility":
          removed = (
            await tx.nisEligibilityConfig.deleteMany({
              where: { organizationId: organization.id, effectiveFrom: version.effectiveFrom },
            })
          ).count;
          break;
        case "health":
          removed = (
            await tx.healthSurchargeConfig.deleteMany({
              where: { organizationId: organization.id, id: version.key },
            })
          ).count;
          break;
        case "gratuityPolicy":
          // Its tax bands go with it (cascade); draft estimates lose the link.
          removed = (
            await tx.gratuityPolicy.deleteMany({
              where: { organizationId: organization.id, id: version.key },
            })
          ).count;
          break;
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId: organization.id,
          moduleKey: "payroll",
          action: "DELETE",
          entityType: ENTITY_TYPE[kind],
          entityId: version.key,
          description: `Deleted ${RATE_VERSION_NOUN[kind]} effective ${fromKey} (${version.label}).`,
          oldValues: {
            effectiveFrom: fromKey,
            effectiveTo: version.effectiveTo?.toISOString().slice(0, 10) ?? null,
            label: version.label,
            rowsRemoved: removed,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("Unable to delete rate version:", error);
    return { ok: false, message: "Could not delete that version. Try again." };
  }

  const listPath = RATE_VERSION_LIST_PATH[kind];
  revalidatePath("/payroll/settings");
  revalidatePath(listPath);
  if (kind === "gratuityPolicy") revalidatePath("/payroll/gratuity");

  // Open (draft / approved) pay runs from that date pick up the rates now
  // in force, the same as after a save.
  if (kind !== "gratuityPolicy") {
    await recalculateAfterTaxChange({
      organizationId: organization.id,
      taxYear: taxYearForEffectiveFrom(version.effectiveFrom),
      actorUserId: actor.actor.userId,
      reason: `${RATE_VERSION_NOUN[kind]} effective ${fromKey} deleted`,
      effectiveFrom: version.effectiveFrom,
      metadata,
    });
  }

  return {
    ok: true,
    message: `${version.label} deleted.`,
    redirectTo: listPath,
  };
}
