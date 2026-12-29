import "server-only";

import { prisma } from "@/lib/prisma";
import { getAssetById } from "@/src/modules/assets/data/get-assets";
import { isBoardHolder } from "@/src/modules/assets/lib/asset-holder";
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { getProfilePhotoSrcMap } from "@/src/modules/hr/data/profile-photo";
import { personInitials } from "@/src/lib/person-initials";
import { isoDateInTimeZone } from "@/src/lib/today";

export type AssetPreviewActivity = { at: string; text: string };

export type AssetPreview = {
  id: string;
  assetNumber: string;
  title: string;
  subtitle: string | null;
  assetType: string;
  category: string;
  status: string;
  condition: string;
  holder: {
    name: string;
    href: string | null;
    board: boolean;
    /** Two-letter initials, shown when there is no photo. */
    initials: string;
    /** Profile photo URL (the photo route checks who may see it). */
    photoSrc: string | null;
  } | null;
  location: string | null;
  purchaseDate: string | null;
  purchaseDatePrecision: string | null;
  purchaseCostCertainty: string | null;
  warrantyEndsOn: string | null;
  purchaseCost: string | null;
  currencyCode: string;
  serialNumber: string | null;
  loanDue: string | null;
  loanOverdue: boolean;
  lastVerified: { at: string; outcome: string } | null;
  activity: AssetPreviewActivity[];
  /** For the panel's Return or move: who holds it now and whether custody can change. */
  custody: {
    assignedEmployeeId: string | null;
    /** Where it is recorded while a person has it. */
    keptAt: string | null;
    isAssigned: boolean;
    pairedChildCount: number;
    /** A paired item moves with its parent; a disposed asset no longer moves. */
    locked: boolean;
  };
};

function personName(person: { firstName: string; lastName: string; preferredName: string | null }) {
  return `${person.preferredName?.trim() || person.firstName} ${person.lastName}`.trim();
}

/** The selected asset for the register's side panel (same access as the register). */
export async function getAssetPreview(id: string, now = new Date()): Promise<AssetPreview | null> {
  const asset = await getAssetById(id);
  if (!asset) return null;

  const open = asset.assignments.find((row) => !row.returnedAt) ?? null;
  const holderPerson = open?.employee ?? asset.assignedEmployee ?? null;

  const [verification, photos] = await Promise.all([
    prisma.assetVerificationLine.findFirst({
      where: { assetId: id, observation: { not: "PENDING" }, observedAt: { not: null } },
      orderBy: { observedAt: "desc" },
      select: { observedAt: true, observation: true },
    }),
    getProfilePhotoSrcMap(holderPerson ? [holderPerson.id] : []),
  ]);

  const holder = holderPerson
    ? {
        name: personName(holderPerson),
        initials: personInitials(holderPerson.preferredName ?? holderPerson.firstName, holderPerson.lastName),
        photoSrc: photos.get(holderPerson.id) ?? null,
        board: isBoardHolder(holderPerson),
        href: isBoardHolder(holderPerson)
          ? `/payroll/board/${holderPerson.id}/assets`
          : `/people/employees/${holderPerson.id}/assets`,
      }
    : null;
  const loanDue = open?.expectedReturnAt ?? null;

  const activity: AssetPreviewActivity[] = [];
  for (const row of asset.assignments.slice(0, 6)) {
    const who = row.employee ? personName(row.employee) : row.location?.name ?? "a location";
    if (row.returnedAt) activity.push({ at: row.returnedAt, text: `Returned by ${who}` });
    activity.push({
      at: row.assignedAt,
      text: `${row.assignmentType === "LOAN" ? "Loaned to" : "Assigned to"} ${who}${row.expectedReturnAt ? ` · due ${row.expectedReturnAt.slice(0, 10)}` : ""}`,
    });
  }
  if (verification?.observedAt) {
    activity.push({ at: verification.observedAt.toISOString(), text: `Verified in a count · ${verification.observation.toLowerCase()}` });
  }
  // Only an exact received date goes on the timeline; an approximate one would sort as if it were known.
  if (asset.receivedDate && (!asset.receivedDatePrecision || asset.receivedDatePrecision === "EXACT")) activity.push({ at: asset.receivedDate, text: `Received${asset.supplierName ? ` from ${asset.supplierName}` : ""}` });
  activity.sort((a, b) => b.at.localeCompare(a.at));

  return {
    id: asset.id,
    assetNumber: asset.assetNumber,
    title: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetNumber,
    subtitle: asset.computerName ?? asset.assetTag ?? null,
    assetType: asset.assetType,
    category: asset.category,
    status: asset.status,
    condition: asset.condition,
    holder,
    location: open?.location?.name ?? asset.location?.name ?? null,
    purchaseDate: asset.purchaseDate,
    purchaseDatePrecision: asset.purchaseDatePrecision ?? null,
    purchaseCostCertainty: asset.purchaseCostCertainty ?? null,
    warrantyEndsOn: asset.warrantyEndsOn,
    purchaseCost: asset.purchaseCost,
    currencyCode: asset.currencyCode,
    serialNumber: asset.serialNumber,
    loanDue,
    loanOverdue: Boolean(loanDue && loanDue.slice(0, 10) < isoDateInTimeZone(now)),
    lastVerified: verification?.observedAt
      ? { at: verification.observedAt.toISOString(), outcome: verification.observation }
      : null,
    activity: activity.slice(0, 3),
    custody: {
      assignedEmployeeId: asset.assignedEmployeeId,
      keptAt: asset.assignedEmployeeId ? (asset.location?.name ?? null) : null,
      // Held by someone or placed at an office; a stored location alone (in stock there) is not custody.
      isAssigned: Boolean(open) || Boolean(asset.assignedEmployeeId) || asset.status === "ASSIGNED",
      pairedChildCount: asset.childAssets.length,
      locked: Boolean(asset.parentAssetId) || isAssetDisposalStatus(asset.status),
    },
  };
}
