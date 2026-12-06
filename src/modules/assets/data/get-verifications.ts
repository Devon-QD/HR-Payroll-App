import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import type {
  AssetCategory,
  AssetCondition,
  AssetStatus,
  AssetType,
  AssetVerificationCampaignStatus,
  AssetVerificationObservation,
  AssetVerificationReconcileAction,
} from "@/generated/prisma/client";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";

export type VerificationCampaignListItem = {
  id: string;
  name: string;
  status: AssetVerificationCampaignStatus;
  expectedCount: number;
  observedCount: number;
  varianceCount: number;
  startedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  scopeLocationId: string | null;
  scopeCategory: AssetCategory | null;
  scopeAssetType: AssetType | null;
};

export type VerificationLineRow = {
  id: string;
  assetId: string;
  isUnexpected: boolean;
  snapshotAssetNumber: string;
  snapshotAssetTag: string | null;
  snapshotStatus: AssetStatus;
  snapshotCondition: AssetCondition;
  snapshotEmployeeLabel: string | null;
  snapshotLocationLabel: string | null;
  observation: AssetVerificationObservation;
  observedCondition: AssetCondition | null;
  observedNotes: string | null;
  observedAt: string | null;
  reconcileAction: AssetVerificationReconcileAction | null;
  reconciledAt: string | null;
  asset: {
    id: string;
    assetNumber: string;
    assetTag: string | null;
    status: AssetStatus;
    condition: AssetCondition;
  };
};

export type VerificationCampaignDetail = VerificationCampaignListItem & {
  notes: string | null;
  lines: VerificationLineRow[];
};

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export const listVerificationCampaigns = cache(
  async function listVerificationCampaigns(): Promise<
    VerificationCampaignListItem[]
  > {
    const organizationId = await getDefaultOrganizationId();
    if (!organizationId) return [];

    const rows = await prisma.assetVerificationCampaign.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        name: true,
        status: true,
        expectedCount: true,
        observedCount: true,
        varianceCount: true,
        startedAt: true,
        closedAt: true,
        createdAt: true,
        scopeLocationId: true,
        scopeCategory: true,
        scopeAssetType: true,
      },
    });

    return rows.map((row) => ({
      ...row,
      startedAt: toIso(row.startedAt),
      closedAt: toIso(row.closedAt),
      createdAt: row.createdAt.toISOString(),
    }));
  },
);

export const getVerificationCampaignById = cache(
  async function getVerificationCampaignById(
    id: string,
  ): Promise<VerificationCampaignDetail | null> {
    const organizationId = await getDefaultOrganizationId();
    if (!organizationId) return null;

    const campaign = await prisma.assetVerificationCampaign.findFirst({
      where: { id, organizationId },
      include: {
        lines: {
          orderBy: [
            { observation: "asc" },
            { snapshotAssetNumber: "asc" },
          ],
          include: {
            asset: {
              select: {
                id: true,
                assetNumber: true,
                assetTag: true,
                status: true,
                condition: true,
              },
            },
          },
        },
      },
    });

    if (!campaign) return null;

    return {
      id: campaign.id,
      name: campaign.name,
      status: campaign.status,
      notes: campaign.notes,
      expectedCount: campaign.expectedCount,
      observedCount: campaign.observedCount,
      varianceCount: campaign.varianceCount,
      startedAt: toIso(campaign.startedAt),
      closedAt: toIso(campaign.closedAt),
      createdAt: campaign.createdAt.toISOString(),
      scopeLocationId: campaign.scopeLocationId,
      scopeCategory: campaign.scopeCategory,
      scopeAssetType: campaign.scopeAssetType,
      lines: campaign.lines.map((line) => ({
        id: line.id,
        assetId: line.assetId,
        isUnexpected: line.isUnexpected,
        snapshotAssetNumber: line.snapshotAssetNumber,
        snapshotAssetTag: line.snapshotAssetTag,
        snapshotStatus: line.snapshotStatus,
        snapshotCondition: line.snapshotCondition,
        snapshotEmployeeLabel: line.snapshotEmployeeLabel,
        snapshotLocationLabel: line.snapshotLocationLabel,
        observation: line.observation,
        observedCondition: line.observedCondition,
        observedNotes: line.observedNotes,
        observedAt: toIso(line.observedAt),
        reconcileAction: line.reconcileAction,
        reconciledAt: toIso(line.reconciledAt),
        asset: line.asset,
      })),
    };
  },
);

export const listOpenVerificationCampaigns = cache(
  async function listOpenVerificationCampaigns(): Promise<
    Array<{ id: string; name: string }>
  > {
    const organizationId = await getDefaultOrganizationId();
    if (!organizationId) return [];

    return prisma.assetVerificationCampaign.findMany({
      where: { organizationId, status: "OPEN" },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: { id: true, name: true },
    });
  },
);

/** Scan card payload for /assets/by-tag mode=assign|verify. */
export type AssetScanCard = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  assetType: AssetType;
  status: AssetStatus;
  condition: AssetCondition;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
  assignedEmployeeId: string | null;
  locationId: string | null;
  assignedEmployee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    preferredName: string | null;
    workforceCategory?: string | null;
  } | null;
  location: { id: string; code: string; name: string } | null;
  parentAssetId: string | null;
  updatedAt: string;
};

export const getAssetScanCard = cache(async function getAssetScanCard(
  id: string,
): Promise<AssetScanCard | null> {
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return null;

  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id, organizationId, archivedAt: null }, await assetWhereFor("view")] },
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      assetType: true,
      status: true,
      condition: true,
      manufacturer: true,
      modelName: true,
      serialNumber: true,
      assignedEmployeeId: true,
      locationId: true,
      parentAssetId: true,
      updatedAt: true,
      assignedEmployee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          workforceCategory: true,
        },
      },
      location: { select: { id: true, code: true, name: true } },
    },
  });

  if (!asset) return null;

  return {
    ...asset,
    updatedAt: asset.updatedAt.toISOString(),
  };
});
