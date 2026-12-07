import "server-only";

import { prisma } from "@/lib/prisma";

export type AssetVerificationEntry = {
  id: string;
  campaignId: string;
  campaignName: string;
  campaignStatus: string;
  observation: string;
  observedAt: string | null;
  observedCondition: string | null;
  observedNotes: string | null;
  reconcileAction: string | null;
  reconciledAt: string | null;
};

export type AssetHistoryEntry = {
  id: string;
  action: string;
  description: string | null;
  at: string;
  by: string | null;
};

/**
 * Every verification line for one asset, newest first (phase D overview).
 * Callers load the asset through the scoped getAssetById first; this read is
 * by that asset's id.
 */
export async function loadAssetVerificationEntries(
  organizationId: string,
  assetId: string,
): Promise<AssetVerificationEntry[]> {
  const lines = await prisma.assetVerificationLine.findMany({
    where: { organizationId, assetId },
    orderBy: [{ observedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    take: 50,
    select: {
      id: true,
      observation: true,
      observedAt: true,
      observedCondition: true,
      observedNotes: true,
      reconcileAction: true,
      reconciledAt: true,
      campaign: { select: { id: true, name: true, status: true } },
    },
  });
  return lines.map((line) => ({
    id: line.id,
    campaignId: line.campaign.id,
    campaignName: line.campaign.name,
    campaignStatus: line.campaign.status,
    observation: line.observation,
    observedAt: line.observedAt?.toISOString() ?? null,
    observedCondition: line.observedCondition,
    observedNotes: line.observedNotes,
    reconcileAction: line.reconcileAction,
    reconciledAt: line.reconciledAt?.toISOString() ?? null,
  }));
}

/** The asset's audit trail, newest first (edits, custody, documents, disposal). */
export async function loadAssetHistory(organizationId: string, assetId: string): Promise<AssetHistoryEntry[]> {
  const events = await prisma.auditEvent.findMany({
    where: { organizationId, entityType: "Asset", entityId: assetId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      action: true,
      description: true,
      createdAt: true,
      user: { select: { firstName: true, lastName: true } },
    },
  });
  return events.map((event) => ({
    id: event.id,
    action: event.action,
    description: event.description,
    at: event.createdAt.toISOString(),
    by: event.user ? `${event.user.firstName} ${event.user.lastName}`.trim() : null,
  }));
}
