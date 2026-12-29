"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import {
  parseAssetCategory,
  parseAssetCondition,
  parseAssetType,
} from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  parseScanObservation,
  parseVerificationReconcileAction,
  recountCampaignTotals,
  VERIFICATION_SNAPSHOT_EXCLUDED_STATUSES,
  type AssetVerificationObservationValue,
} from "@/src/modules/assets/lib/asset-verification";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { recordDisposal } from "@/src/modules/assets/services/asset-disposal";
import { todayIsoDate } from "@/src/lib/today";


/**
 * Campaigns are organisation-wide today (expected counts, variance), so a
 * scoped grant cannot run one without seeing other groups' assets. Scoped
 * participation arrives with the verification slice.
 */
async function requireVerifyActor() {
  const actor = await requireAssetActor("verify");
  if (!actor.ok) return actor;
  if (!actor.access.canEverywhere("verify")) {
    return {
      ok: false as const,
      message: "Verification campaigns need organisation-wide verify access.",
    };
  }
  return actor;
}

export type VerificationFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function revalidateVerificationPaths(campaignId?: string) {
  revalidatePath("/assets");
  revalidatePath("/assets/verifications");
  revalidatePath("/assets/by-tag");
  if (campaignId) {
    revalidatePath(`/assets/verifications/${campaignId}`);
  }
}

async function refreshCampaignCounts(
  campaignId: string,
  organizationId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const lines = await client.assetVerificationLine.findMany({
    where: { campaignId, organizationId },
    select: { observation: true },
  });
  const { observedCount, varianceCount } = recountCampaignTotals(
    lines.map((line) => line.observation as AssetVerificationObservationValue),
  );
  await client.assetVerificationCampaign.update({
    where: { id: campaignId },
    data: { observedCount, varianceCount },
  });
}

/**
 * Create a DRAFT campaign (no snapshot yet).
 */
export async function createVerificationCampaign(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const name = textValue(formData, "name");
  if (!name) {
    return { status: "error", message: "Enter a campaign name." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const notes = nullableText(formData, "notes");
  const scopeLocationId = nullableText(formData, "scopeLocationId");
  const scopeCategory = parseAssetCategory(
    nullableText(formData, "scopeCategory") ?? undefined,
  );
  const scopeAssetType = parseAssetType(
    nullableText(formData, "scopeAssetType") ?? undefined,
  );

  if (scopeLocationId) {
    const location = await prisma.location.findFirst({
      where: { id: scopeLocationId, organizationId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!location) {
      return { status: "error", message: "We couldn't find the location you chose. It may have been removed — refresh the page and choose again." };
    }
  }

  const audit = await getAuditRequestMetadata(formData);

  const created = await prisma.$transaction(async (tx) => {
    const campaign = await tx.assetVerificationCampaign.create({
      data: {
        organizationId,
        name,
        notes,
        scopeLocationId,
        scopeCategory,
        scopeAssetType,
        createdByUserId: actor.actor.userId,
      },
      select: { id: true },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_CREATED",
        entityType: "AssetVerificationCampaign",
        entityId: campaign.id,
        description: `Created verification campaign “${name}”.`,
        newValues: {
          name,
          scopeLocationId,
          scopeCategory,
          scopeAssetType,
        },
        ...audit,
      },
    });

    return campaign;
  });

  revalidateVerificationPaths(created.id);
  redirect(`/assets/verifications/${created.id}`);
}

/**
 * Start DRAFT → OPEN and snapshot in-scope assets as PENDING lines.
 */
export async function startVerificationCampaign(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const campaignId = textValue(formData, "campaignId");
  if (!campaignId) {
    return { status: "error", message: "Something went wrong opening this verification check. Refresh the page and try again." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const campaign = await prisma.assetVerificationCampaign.findFirst({
    where: { id: campaignId, organizationId },
  });

  if (!campaign) {
    return { status: "error", message: "We couldn't find this verification check. It may have been deleted — refresh the page." };
  }
  if (campaign.status !== "DRAFT") {
    return { status: "error", message: "Only draft campaigns can be started." };
  }

  const assets = await prisma.asset.findMany({
    where: {
      organizationId,
      archivedAt: null,
      status: { notIn: [...VERIFICATION_SNAPSHOT_EXCLUDED_STATUSES] },
      ...(campaign.scopeLocationId
        ? { locationId: campaign.scopeLocationId }
        : {}),
      ...(campaign.scopeCategory ? { category: campaign.scopeCategory } : {}),
      ...(campaign.scopeAssetType ? { assetType: campaign.scopeAssetType } : {}),
    },
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      status: true,
      condition: true,
      assignedEmployeeId: true,
      locationId: true,
      assignedEmployee: {
        select: {
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
        },
      },
      location: { select: { code: true, name: true } },
    },
    orderBy: { assetNumber: "asc" },
  });

  const audit = await getAuditRequestMetadata(formData);
  const startedAt = new Date();

  await prisma.$transaction(async (tx) => {
    if (assets.length > 0) {
      await tx.assetVerificationLine.createMany({
        data: assets.map((asset) => ({
          organizationId,
          campaignId,
          assetId: asset.id,
          isUnexpected: false,
          snapshotAssetNumber: asset.assetNumber,
          snapshotAssetTag: asset.assetTag,
          snapshotStatus: asset.status,
          snapshotCondition: asset.condition,
          snapshotEmployeeId: asset.assignedEmployeeId,
          snapshotEmployeeLabel: asset.assignedEmployee
            ? `${asset.assignedEmployee.employeeNumber} — ${employeeDisplayName(asset.assignedEmployee)}`
            : null,
          snapshotLocationId: asset.locationId,
          snapshotLocationLabel: asset.location
            ? `${asset.location.code} — ${asset.location.name}`
            : null,
          observation: "PENDING",
        })),
      });
    }

    await tx.assetVerificationCampaign.update({
      where: { id: campaignId },
      data: {
        status: "OPEN",
        startedAt,
        expectedCount: assets.length,
        observedCount: 0,
        varianceCount: 0,
      },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_STARTED",
        entityType: "AssetVerificationCampaign",
        entityId: campaignId,
        description: `Started verification “${campaign.name}” with ${assets.length} expected asset${assets.length === 1 ? "" : "s"}.`,
        newValues: { expectedCount: assets.length, startedAt: startedAt.toISOString() },
        ...audit,
      },
    });
  });

  revalidateVerificationPaths(campaignId);
  return {
    status: "success",
    message: `Campaign opened with ${assets.length} assets to verify.`,
  };
}

/**
 * Record an observation for a scanned/selected asset.
 * Does NOT update Asset register fields.
 */
export async function recordVerificationObservation(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const campaignId = textValue(formData, "campaignId");
  const assetId = textValue(formData, "assetId");
  const observation = parseScanObservation(textValue(formData, "observation"));
  const observedCondition = parseAssetCondition(
    nullableText(formData, "observedCondition") ?? undefined,
  );
  const observedNotes = nullableText(formData, "observedNotes");

  if (!campaignId || !assetId) {
    return { status: "error", message: "Something went wrong opening this verification check. Refresh the page and try again." };
  }
  if (!observation) {
    return {
      status: "error",
      message: "Choose OK, Missing, Damaged, or Unexpected.",
    };
  }
  if (observation === "DAMAGED" && !observedCondition) {
    return {
      status: "error",
      message: "Select the observed condition for damaged assets.",
    };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const campaign = await prisma.assetVerificationCampaign.findFirst({
    where: { id: campaignId, organizationId },
    select: { id: true, status: true, name: true },
  });
  if (!campaign) {
    return { status: "error", message: "We couldn't find this verification check. It may have been deleted — refresh the page." };
  }
  if (campaign.status !== "OPEN") {
    return {
      status: "error",
      message: "Observations can only be recorded on open campaigns.",
    };
  }

  const asset = await prisma.asset.findFirst({
    where: { id: assetId, organizationId, archivedAt: null },
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      status: true,
      condition: true,
      assignedEmployeeId: true,
      locationId: true,
      assignedEmployee: {
        select: {
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
        },
      },
      location: { select: { code: true, name: true } },
    },
  });
  if (!asset) {
    return { status: "error", message: "We couldn't find this asset. It may have been deleted — refresh the page." };
  }

  const existing = await prisma.assetVerificationLine.findFirst({
    where: { campaignId, assetId, organizationId },
  });

  if (existing?.reconciledAt) {
    return {
      status: "error",
      message: "This line was already reconciled; observation is locked.",
    };
  }

  const observedAt = new Date();
  const effectiveObservation =
    observation === "UNEXPECTED" || existing?.isUnexpected
      ? ("UNEXPECTED" as const)
      : observation;

  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.assetVerificationLine.update({
        where: { id: existing.id },
        data: {
          observation: effectiveObservation,
          observedCondition:
            effectiveObservation === "DAMAGED" ? observedCondition : null,
          observedNotes,
          observedAt,
          observedByUserId: actor.actor.userId,
        },
      });
    } else {
      await tx.assetVerificationLine.create({
        data: {
          organizationId,
          campaignId,
          assetId,
          isUnexpected: true,
          snapshotAssetNumber: asset.assetNumber,
          snapshotAssetTag: asset.assetTag,
          snapshotStatus: asset.status,
          snapshotCondition: asset.condition,
          snapshotEmployeeId: asset.assignedEmployeeId,
          snapshotEmployeeLabel: asset.assignedEmployee
            ? `${asset.assignedEmployee.employeeNumber} — ${employeeDisplayName(asset.assignedEmployee)}`
            : null,
          snapshotLocationId: asset.locationId,
          snapshotLocationLabel: asset.location
            ? `${asset.location.code} — ${asset.location.name}`
            : null,
          observation: "UNEXPECTED",
          observedCondition:
            observation === "DAMAGED" ? observedCondition : null,
          observedNotes,
          observedAt,
          observedByUserId: actor.actor.userId,
        },
      });
    }

    await refreshCampaignCounts(campaignId, organizationId, tx);

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_OBSERVED",
        entityType: "AssetVerificationLine",
        entityId: existing?.id ?? assetId,
        description: `Observed ${asset.assetNumber} as ${effectiveObservation} in “${campaign.name}” (register unchanged).`,
        newValues: {
          campaignId,
          assetId,
          observation: effectiveObservation,
          observedCondition,
          registerMutated: false,
        },
        ...audit,
      },
    });
  });

  revalidateVerificationPaths(campaignId);
  revalidatePath(`/assets/${assetId}`);

  return {
    status: "success",
    message: `Recorded ${effectiveObservation} for ${asset.assetNumber}. Register not changed.`,
  };
}

/**
 * Close OPEN → CLOSED. Remaining PENDING lines become MISSING.
 * Does not mutate Asset rows.
 */
export async function closeVerificationCampaign(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const campaignId = textValue(formData, "campaignId");
  if (!campaignId) {
    return { status: "error", message: "Something went wrong opening this verification check. Refresh the page and try again." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const campaign = await prisma.assetVerificationCampaign.findFirst({
    where: { id: campaignId, organizationId },
  });
  if (!campaign) {
    return { status: "error", message: "We couldn't find this verification check. It may have been deleted — refresh the page." };
  }
  if (campaign.status !== "OPEN") {
    return { status: "error", message: "Only open campaigns can be closed." };
  }

  const closedAt = new Date();
  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    await tx.assetVerificationLine.updateMany({
      where: {
        campaignId,
        organizationId,
        observation: "PENDING",
        isUnexpected: false,
      },
      data: {
        observation: "MISSING",
        observedAt: closedAt,
        observedByUserId: actor.actor.userId,
        observedNotes: "Auto-marked missing on campaign close.",
      },
    });

    await refreshCampaignCounts(campaignId, organizationId, tx);

    const refreshed = await tx.assetVerificationCampaign.findFirstOrThrow({
      where: { id: campaignId },
      select: { observedCount: true, varianceCount: true, expectedCount: true },
    });

    await tx.assetVerificationCampaign.update({
      where: { id: campaignId },
      data: {
        status: "CLOSED",
        closedAt,
        closedByUserId: actor.actor.userId,
      },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_CLOSED",
        entityType: "AssetVerificationCampaign",
        entityId: campaignId,
        description: `Closed verification “${campaign.name}” — variance ${refreshed.varianceCount} of ${refreshed.expectedCount} expected (register unchanged until reconcile).`,
        newValues: {
          ...refreshed,
          closedAt: closedAt.toISOString(),
          registerMutated: false,
        },
        ...audit,
      },
    });
  });

  revalidateVerificationPaths(campaignId);
  return {
    status: "success",
    message: "Campaign closed. Reconcile variance lines to update the register.",
  };
}

/**
 * Explicit reconcile — the only path that may mutate Asset from a campaign.
 */
export async function reconcileVerificationLine(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const lineId = textValue(formData, "lineId");
  const action = parseVerificationReconcileAction(
    textValue(formData, "reconcileAction"),
  );

  if (!lineId) {
    return { status: "error", message: "Something went wrong opening this line. Refresh the page and try again." };
  }
  if (!action) {
    return { status: "error", message: "Choose a reconcile action." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const line = await prisma.assetVerificationLine.findFirst({
    where: { id: lineId, organizationId },
    include: {
      campaign: { select: { id: true, status: true, name: true } },
      asset: {
        select: {
          id: true,
          assetNumber: true,
          status: true,
          condition: true,
          assignedEmployeeId: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!line) {
    return { status: "error", message: "We couldn't find this line. It may have been deleted — refresh the page." };
  }
  if (line.campaign.status !== "CLOSED" && line.campaign.status !== "OPEN") {
    return {
      status: "error",
      message: "Reconcile is only available on open or closed campaigns.",
    };
  }
  if (line.observation === "PENDING") {
    return {
      status: "error",
      message: "Record an observation before reconciling.",
    };
  }
  if (line.reconciledAt) {
    return { status: "error", message: "This line was already reconciled." };
  }

  if (action === "UPDATE_CONDITION") {
    if (line.observation !== "DAMAGED" || !line.observedCondition) {
      return {
        status: "error",
        message: "UPDATE_CONDITION requires a DAMAGED observation with condition.",
      };
    }
  }
  if (action === "MARK_LOST" && line.observation !== "MISSING") {
    return {
      status: "error",
      message: "“Mark as lost” can only be used for items marked Missing.",
    };
  }
  if (action === "MARK_IN_REPAIR" && line.observation !== "DAMAGED") {
    return {
      status: "error",
      message: "“Send for repair” can only be used for items marked Damaged.",
    };
  }

  const reconciledAt = new Date();
  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    if (action === "UPDATE_CONDITION" && line.observedCondition) {
      await tx.asset.update({
        where: { id: line.assetId },
        data: { condition: line.observedCondition },
      });
    } else if (action === "MARK_LOST") {
      await lockAdvisoryXact(tx, "asset-custody", line.assetId);
      await noteAssetMove(tx, actor.actor.userId, "CHECK");
      await recordDisposal(tx, { organizationId, assetIds: [line.assetId], status: "LOST", on: new Date(`${todayIsoDate()}T00:00:00.000Z`), userId: actor.actor.userId, details: { reason: "LOST", note: `Missing in the check “${line.campaign.name}”` } });
      // Close open custody then mark LOST — mirror dispose lite path.
      const open = await tx.assetAssignment.findFirst({
        where: {
          assetId: line.assetId,
          organizationId,
          returnedAt: null,
        },
        select: { id: true },
      });
      if (open) {
        await tx.assetAssignment.update({
          where: { id: open.id },
          data: { returnedAt: reconciledAt, returnedByUserId: actor.actor.userId, returnNotes: `Missing in the check “${line.campaign.name}”` },
        });
      }
      await tx.asset.update({
        where: { id: line.assetId },
        data: {
          status: "LOST",
          assignedEmployeeId: null,
          locationId: null,
        },
      });
    } else if (action === "MARK_IN_REPAIR") {
      await tx.asset.update({
        where: { id: line.assetId },
        data: {
          status: "IN_REPAIR",
          ...(line.observedCondition
            ? { condition: line.observedCondition }
            : {}),
        },
      });
    }
    // NONE: acknowledge variance without register write

    await tx.assetVerificationLine.update({
      where: { id: lineId },
      data: {
        reconcileAction: action,
        reconciledAt,
        reconciledByUserId: actor.actor.userId,
      },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_RECONCILED",
        entityType: "AssetVerificationLine",
        entityId: lineId,
        description: `Reconciled ${line.asset.assetNumber} in “${line.campaign.name}” via ${action}.`,
        oldValues: {
          status: line.asset.status,
          condition: line.asset.condition,
        },
        newValues: {
          reconcileAction: action,
          observation: line.observation,
          observedCondition: line.observedCondition,
        },
        ...audit,
      },
    });
  });

  await refreshExits(organizationId, { assetId: line.assetId, employeeIds: [line.asset.assignedEmployeeId] });
  revalidateVerificationPaths(line.campaign.id);
  revalidatePath(`/assets/${line.assetId}`);
  if (line.asset.assignedEmployeeId) {
    revalidatePath(`/people/employees/${line.asset.assignedEmployeeId}/assets`);
  }

  return {
    status: "success",
    message:
      action === "NONE"
        ? "Variance noted without changing the register."
        : `Register updated via ${action}.`,
  };
}

export async function cancelVerificationCampaign(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const campaignId = textValue(formData, "campaignId");
  if (!campaignId) {
    return { status: "error", message: "Something went wrong opening this verification check. Refresh the page and try again." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const campaign = await prisma.assetVerificationCampaign.findFirst({
    where: { id: campaignId, organizationId },
  });
  if (!campaign) {
    return { status: "error", message: "We couldn't find this verification check. It may have been deleted — refresh the page." };
  }
  if (campaign.status === "CLOSED" || campaign.status === "CANCELLED") {
    return { status: "error", message: "Campaign is already finished." };
  }

  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    await tx.assetVerificationCampaign.update({
      where: { id: campaignId },
      data: {
        status: "CANCELLED",
        closedAt: new Date(),
        closedByUserId: actor.actor.userId,
      },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_CANCELLED",
        entityType: "AssetVerificationCampaign",
        entityId: campaignId,
        description: `Cancelled verification “${campaign.name}”.`,
        ...audit,
      },
    });
  });

  revalidateVerificationPaths(campaignId);
  return { status: "success", message: "Campaign cancelled." };
}

/**
 * Correct a campaign that has not finished. Name and notes can change while
 * it is a draft or open; the scope (location, category, type) only while it is
 * a draft, because starting takes the list of assets from it.
 */
export async function updateVerificationCampaign(
  _previousState: VerificationFormState,
  formData: FormData,
): Promise<VerificationFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireVerifyActor();
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const campaignId = textValue(formData, "campaignId");
  if (!campaignId) {
    return { status: "error", message: "Something went wrong opening this verification check. Refresh the page and try again." };
  }
  const name = textValue(formData, "name");
  if (!name) {
    return { status: "error", message: "Enter a campaign name." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const campaign = await prisma.assetVerificationCampaign.findFirst({
    where: { id: campaignId, organizationId },
  });
  if (!campaign) {
    return { status: "error", message: "We couldn't find this verification check. It may have been deleted — refresh the page." };
  }
  if (campaign.status !== "DRAFT" && campaign.status !== "OPEN") {
    return {
      status: "error",
      message: "This campaign is finished, so it can't be changed. Start a new one if you need to count again.",
    };
  }

  const notes = nullableText(formData, "notes");
  const isDraft = campaign.status === "DRAFT";
  const scopeLocationId = isDraft ? nullableText(formData, "scopeLocationId") : campaign.scopeLocationId;
  const scopeCategory = isDraft
    ? (parseAssetCategory(nullableText(formData, "scopeCategory") ?? undefined) ?? null)
    : campaign.scopeCategory;
  const scopeAssetType = isDraft
    ? (parseAssetType(nullableText(formData, "scopeAssetType") ?? undefined) ?? null)
    : campaign.scopeAssetType;

  if (isDraft && scopeLocationId && scopeLocationId !== campaign.scopeLocationId) {
    const location = await prisma.location.findFirst({
      where: { id: scopeLocationId, organizationId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!location) {
      return { status: "error", message: "We couldn't find the location you chose. It may have been removed — refresh the page and choose again." };
    }
  }

  const before = {
    name: campaign.name,
    notes: campaign.notes,
    scopeLocationId: campaign.scopeLocationId,
    scopeCategory: campaign.scopeCategory,
    scopeAssetType: campaign.scopeAssetType,
  };
  const after = { name, notes, scopeLocationId, scopeCategory, scopeAssetType };
  const changed = (Object.keys(after) as (keyof typeof after)[]).filter((key) => before[key] !== after[key]);
  if (changed.length === 0) {
    return { status: "success", message: "Nothing changed." };
  }

  const audit = await getAuditRequestMetadata(formData);
  const saved = await prisma.$transaction(async (tx) => {
    // Only while it is still a draft or open (starting or closing at the same moment wins).
    const updated = await tx.assetVerificationCampaign.updateMany({
      where: { id: campaignId, organizationId, status: campaign.status },
      data: after,
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_VERIFICATION_UPDATED",
        entityType: "AssetVerificationCampaign",
        entityId: campaignId,
        description: `Changed verification campaign “${name}” (${changed.join(", ")}).`,
        oldValues: Object.fromEntries(changed.map((key) => [key, before[key]])),
        newValues: Object.fromEntries(changed.map((key) => [key, after[key]])),
        ...audit,
      },
    });
    return true;
  });
  if (!saved) {
    return { status: "error", message: "The campaign was started or finished meanwhile. Refresh the page and try again." };
  }

  revalidateVerificationPaths(campaignId);
  return { status: "success", message: "Campaign saved." };
}
