import { prisma } from "@/lib/prisma";
import { getExpiryStatus } from "@/src/modules/hr/lib/correspondence-visibility";
import {
  type ChecklistCompletenessSummary,
  type EmployeeFileChecklistItemType,
  type PackChecklistSlot,
  type ResolvedChecklistItem,
  applyPendingFileUpdateRequests,
  formatRequiredCompletenessLabel,
  resolveEmployeeFileChecklist,
  summarizeChecklistCompleteness,
  withWorkPermitSlot,
} from "@/src/modules/hr/lib/employee-file-checklist";
import {
  packSlotsFromItems,
  resolveEmployeeFilePack,
} from "@/src/modules/hr/services/employee-file-packs";
import { loadStoredFileVersionChains } from "@/src/modules/hr/lib/load-stored-file-version-chains";
import type { StoredFileVersionEntry } from "@/src/modules/hr/lib/stored-file-version-chain";

export type EmployeeFileChecklistView = {
  employeeId: string;
  items: Array<
    ResolvedChecklistItem & {
      downloadHref: string | null;
      /** Number and dates of the credential behind ID, permit and certificate slots. */
      details: {
        referenceNumber: string | null;
        issueDate: string | null;
        expiryDate: string | null;
        expiryStatus: "EXPIRED" | "EXPIRING" | "OK";
        addedByUserId: string | null;
      } | null;
      fileName: string | null;
      linkedHref: string | null;
      checklistItemId: string | null;
      storedFileId: string | null;
      versions: StoredFileVersionEntry[];
    }
  >;
  /** Applicable EmployeeFilePack (workforce/contract match). */
  pack: {
    id: string;
    code: string;
    name: string;
  } | null;
  /** Pack slots used for rendering / bulk upload. */
  packSlots: PackChecklistSlot[];
  /** Satisfied required items including N/A. */
  completeCount: number;
  /** Required pack slots (N/A included in the denominator). */
  totalCount: number;
  /** @deprecated Prefer totalCount — N/A now counts as satisfied. */
  totalApplicableCount: number;
  percentComplete: number;
  isComplete: boolean;
  missingLabels: string[];
  completeness: ChecklistCompletenessSummary;
  /** e.g. "Required (3/4)" from the applicable pack. */
  requiredLabel: string;
};

function checklistDownloadHref(
  employeeId: string,
  itemType: EmployeeFileChecklistItemType,
  options: {
    hasDirectAttachment: boolean;
    credentialId: string | null;
    qualificationDocumentId: string | null;
  },
): string | null {
  if (options.hasDirectAttachment) {
    return `/people/employees/${employeeId}/documents/checklist/${itemType}/file`;
  }

  if (options.credentialId) {
    return `/people/employees/${employeeId}/credentials/${options.credentialId}/attachment`;
  }

  if (options.qualificationDocumentId) {
    return `/people/employees/${employeeId}/qualifications/${options.qualificationDocumentId}/file`;
  }

  return null;
}

function checklistLinkedHref(
  employeeId: string,
  item: ResolvedChecklistItem,
  options?: { selfServiceOnly?: boolean },
): string | null {
  if (item.correspondenceId) {
    return options?.selfServiceOnly
      ? `/me/documents/${item.correspondenceId}`
      : `/people/employees/${employeeId}/documents/${item.correspondenceId}`;
  }

  if (options?.selfServiceOnly) {
    return null;
  }

  if (item.qualificationDocumentId) {
    return `/people/employees/${employeeId}/qualifications/${item.qualificationDocumentId}/edit`;
  }

  if (item.credentialId) {
    return `/people/employees/${employeeId}/credentials/${item.credentialId}/edit`;
  }

  return null;
}

export async function getEmployeeFileChecklist(
  employeeId: string,
  options?: { selfServiceOnly?: boolean },
): Promise<EmployeeFileChecklistView | null> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      workforceCategory: true,
      idType: true,
      contracts: {
        where: { isCurrent: true },
        select: { contractType: true },
        take: 1,
        orderBy: { startDate: "desc" },
      },
    },
  });

  if (!employee) {
    return null;
  }

  const pack = await resolveEmployeeFilePack({
    organizationId: employee.organizationId,
    workforceCategory: employee.workforceCategory,
    contractType: employee.contracts[0]?.contractType ?? null,
  });

  const isNonNational = employee.idType === "NON_NATIONAL";
  const packSlots = pack
    ? withWorkPermitSlot(packSlotsFromItems(pack.items), isNonNational)
    : undefined;

  const visibilityFilter = options?.selfServiceOnly
    ? { employeeVisible: true }
    : {};

  const [overrides, qualifications, credentials, correspondences, openRequests] =
    await Promise.all([
      prisma.employeeFileChecklistItem.findMany({
        where: {
          employeeId,
          ...(options?.selfServiceOnly ? { employeeVisible: true } : {}),
        },
        select: {
          id: true,
          itemType: true,
          notApplicable: true,
          notes: true,
          qualificationDocumentId: true,
          credentialId: true,
          correspondenceId: true,
          fileName: true,
          storageKey: true,
          storedFileId: true,
          employeeVisible: true,
          assumptionOfDutySignedAt: true,
        },
      }),
      prisma.employeeQualificationDocument.findMany({
        where: { employeeId, ...visibilityFilter },
        select: {
          id: true,
          title: true,
          storageKey: true,
          storedFileId: true,
          employeeVisible: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.employeeCredential.findMany({
        // A replaced copy is history; the newer one fills the slot.
        where: { employeeId, renewedById: null, ...visibilityFilter },
        select: {
          id: true,
          name: true,
          storageKey: true,
          storedFileId: true,
          employeeVisible: true,
          referenceNumber: true,
          addedByUserId: true,
          issueDate: true,
          expiryDate: true,
          remindersOffAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.employeeCorrespondence.findMany({
        where: {
          employeeId,
          ...(options?.selfServiceOnly
            ? {
                employeeVisible: true,
                status: { in: ["ISSUED", "ACKNOWLEDGED"] },
              }
            : {}),
        },
        select: {
          id: true,
          title: true,
          subType: true,
          status: true,
          requiresAcknowledgement: true,
          acknowledgedAt: true,
          employeeVisible: true,
        },
        orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      }),
      prisma.employeeFileUpdateRequest.findMany({
        where: { employeeId, status: "OPEN" },
        select: { requestType: true, storageKey: true },
      }),
    ]);

  const resolved = applyPendingFileUpdateRequests(
    resolveEmployeeFileChecklist({
      overrides,
      qualifications: qualifications.map((item) => ({
        id: item.id,
        title: item.title,
        hasAttachment: Boolean(item.storageKey),
        employeeVisible: item.employeeVisible,
      })),
      credentials: credentials.map((item) => ({
        id: item.id,
        name: item.name,
        hasAttachment: Boolean(item.storageKey),
        employeeVisible: item.employeeVisible,
      })),
      correspondences,
      selfServiceOnly: options?.selfServiceOnly,
      packItems: packSlots,
      isNonNational,
    }),
    openRequests.map((request) => ({
      requestType: request.requestType,
      hasAttachment: Boolean(request.storageKey),
    })),
  );

  const overrideByType = new Map(
    overrides.map((row) => [row.itemType, row] as const),
  );
  const credentialById = new Map(
    credentials.map((row) => [row.id, row] as const),
  );
  const qualificationById = new Map(
    qualifications.map((row) => [row.id, row] as const),
  );

  const versionChains = options?.selfServiceOnly
    ? new Map<string, StoredFileVersionEntry[]>()
    : await loadStoredFileVersionChains([
        ...overrides.map((row) => row.storedFileId),
        ...credentials.map((row) => row.storedFileId),
        ...qualifications.map((row) => row.storedFileId),
      ]);

  const items = resolved.map((item) => {
    const downloadHref = checklistDownloadHref(employeeId, item.itemType, {
      hasDirectAttachment: item.sourceKind === "attachment",
      credentialId:
        item.sourceKind === "credential" && item.hasDirectAttachment
          ? item.credentialId
          : null,
      qualificationDocumentId:
        item.sourceKind === "qualification" && item.hasDirectAttachment
          ? item.qualificationDocumentId
          : null,
    });

    const override = overrideByType.get(item.itemType);
    let storedFileId: string | null = null;
    if (item.sourceKind === "attachment") {
      storedFileId = override?.storedFileId ?? null;
    } else if (item.sourceKind === "credential" && item.credentialId) {
      storedFileId = credentialById.get(item.credentialId)?.storedFileId ?? null;
    } else if (
      item.sourceKind === "qualification" &&
      item.qualificationDocumentId
    ) {
      storedFileId =
        qualificationById.get(item.qualificationDocumentId)?.storedFileId ??
        null;
    }

    const credential =
      item.sourceKind === "credential" && item.credentialId
        ? credentialById.get(item.credentialId)
        : undefined;

    return {
      ...item,
      downloadHref,
      details: credential
        ? {
            referenceNumber: credential.referenceNumber,
            issueDate: credential.issueDate?.toISOString().slice(0, 10) ?? null,
            expiryDate:
              credential.expiryDate?.toISOString().slice(0, 10) ?? null,
            expiryStatus: credential.remindersOffAt ? "OK" : getExpiryStatus(credential.expiryDate),
            addedByUserId: credential.addedByUserId,
          }
        : null,
      fileName:
        item.sourceKind === "attachment" ? (override?.fileName ?? null) : null,
      linkedHref: checklistLinkedHref(employeeId, item, options),
      checklistItemId: override?.id ?? null,
      storedFileId,
      versions: storedFileId ? (versionChains.get(storedFileId) ?? []) : [],
    };
  });

  const completeness = summarizeChecklistCompleteness(items);

  return {
    employeeId,
    items,
    pack: pack
      ? { id: pack.id, code: pack.code, name: pack.name }
      : null,
    packSlots: packSlots ?? items.map((item, index) => ({
      itemType: item.itemType,
      required: item.required,
      sortOrder: (index + 1) * 10,
      label: item.label,
    })),
    completeCount: completeness.completeCount,
    totalCount: completeness.totalCount,
    totalApplicableCount: completeness.totalCount,
    percentComplete: completeness.percentComplete,
    isComplete: completeness.isComplete,
    missingLabels: completeness.missingLabels,
    completeness,
    requiredLabel: formatRequiredCompletenessLabel(completeness),
  };
}
