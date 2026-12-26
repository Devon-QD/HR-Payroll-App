import { prisma } from "@/lib/prisma";
import { getExpiryStatus } from "@/src/modules/hr/lib/correspondence-visibility";
import { loadStoredFileVersionChains } from "@/src/modules/hr/lib/load-stored-file-version-chains";
import { sortQualificationDocumentsByAuthority } from "@/src/modules/hr/lib/qualification-document-authority";
import type { StoredFileVersionEntry } from "@/src/modules/hr/lib/stored-file-version-chain";

function formatDate(value: Date | null | undefined): string | null {
  if (!value) {
    return null;
  }

  return value.toISOString().slice(0, 10);
}

/** Replaced copies after the ones that count; otherwise the order is kept. */
function replacedLast<T extends { renewedById: string | null }>(items: T[]): T[] {
  return [...items.filter((item) => !item.renewedById), ...items.filter((item) => item.renewedById)];
}

/** History and "not needed" entries stay on the file but ask for nothing. */
function documentStanding(item: { renewedById: string | null; remindersOffAt: Date | null }): CredentialListItem["standing"] {
  return item.renewedById ? "replaced" : item.remindersOffAt ? "not-needed" : null;
}

export type CredentialListItem = {
  id: string;
  name: string;
  issuer: string | null;
  referenceNumber: string | null;
  /** Who added it; employees may delete their own. */
  addedByUserId: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  employeeVisible: boolean;
  expiryStatus: "EXPIRED" | "EXPIRING" | "OK";
  /** Set when a newer copy replaced it, or it was marked "not needed any more". */
  standing: "replaced" | "not-needed" | null;
  hasAttachment: boolean;
  downloadHref: string | null;
  mimeType: string | null;
  storedFileId: string | null;
  versions: StoredFileVersionEntry[];
};

export type TrainingListItem = {
  id: string;
  courseName: string;
  provider: string | null;
  completedAt: string;
  expiryDate: string | null;
  employeeVisible: boolean;
  expiryStatus: "EXPIRED" | "EXPIRING" | "OK";
  /** Set when a newer copy replaced it, or it was marked "not needed any more". */
  standing: "replaced" | "not-needed" | null;
  hasAttachment: boolean;
  downloadHref: string | null;
  mimeType: string | null;
  storedFileId: string | null;
  versions: StoredFileVersionEntry[];
};

export type QualificationEntryListItem = {
  id: string;
  subjectOrName: string;
  gradeOrResult: string | null;
  level: string | null;
  sortOrder: number;
};

export type QualificationDocumentListItem = {
  id: string;
  title: string;
  documentType: string;
  qualificationSubtype: string | null;
  degreeType: string | null;
  customTypeLabel: string | null;
  programme: string | null;
  awardClass: string | null;
  inProgress: boolean;
  issuer: string | null;
  issueDate: string | null;
  year: number | null;
  employeeVisible: boolean;
  notes: string | null;
  hasAttachment: boolean;
  downloadHref: string | null;
  mimeType: string | null;
  storedFileId: string | null;
  versions: StoredFileVersionEntry[];
  entries: QualificationEntryListItem[];
};

export type EmployeeFileExtras = {
  credentials: CredentialListItem[];
  trainingRecords: TrainingListItem[];
  qualifications: QualificationDocumentListItem[];
  expiringCredentialCount: number;
  expiringTrainingCount: number;
};

export async function getEmployeeFileExtras(
  employeeId: string,
  options?: { selfServiceOnly?: boolean },
): Promise<EmployeeFileExtras> {
  const visibilityFilter = options?.selfServiceOnly
    ? { employeeVisible: true }
    : {};

  const credentialWhere = {
    employeeId,
    ...visibilityFilter,
  };

  const trainingWhere = {
    employeeId,
    ...visibilityFilter,
  };

  const qualificationWhere = {
    employeeId,
    ...visibilityFilter,
  };

  const [credentials, trainingRecords, qualifications] = await Promise.all([
    prisma.employeeCredential.findMany({
      where: credentialWhere,
      orderBy: [{ expiryDate: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        issuer: true,
        referenceNumber: true,
        addedByUserId: true,
        issueDate: true,
        expiryDate: true,
        renewedById: true,
        remindersOffAt: true,
        employeeVisible: true,
        storageKey: true,
        mimeType: true,
        storedFileId: true,
      },
    }),
    prisma.employeeTrainingRecord.findMany({
      where: trainingWhere,
      orderBy: [{ completedAt: "desc" }],
      select: {
        id: true,
        courseName: true,
        provider: true,
        completedAt: true,
        expiryDate: true,
        renewedById: true,
        remindersOffAt: true,
        employeeVisible: true,
        storageKey: true,
        mimeType: true,
        storedFileId: true,
      },
    }),
    prisma.employeeQualificationDocument.findMany({
      where: qualificationWhere,
      orderBy: [{ title: "asc" }],
      select: {
        id: true,
        title: true,
        documentType: true,
        qualificationSubtype: true,
        degreeType: true,
        customTypeLabel: true,
        programme: true,
        awardClass: true,
        inProgress: true,
        issuer: true,
        issueDate: true,
        year: true,
        employeeVisible: true,
        notes: true,
        storageKey: true,
        mimeType: true,
        storedFileId: true,
        entries: {
          orderBy: [{ sortOrder: "asc" }, { subjectOrName: "asc" }],
          select: {
            id: true,
            subjectOrName: true,
            gradeOrResult: true,
            level: true,
            sortOrder: true,
          },
        },
      },
    }),
  ]);

  const versionChains = options?.selfServiceOnly
    ? new Map<string, StoredFileVersionEntry[]>()
    : await loadStoredFileVersionChains([
        ...credentials.map((item) => item.storedFileId),
        ...trainingRecords.map((item) => item.storedFileId),
        ...qualifications.map((item) => item.storedFileId),
      ]);

  const mappedCredentials: CredentialListItem[] = replacedLast(credentials).map((item) => {
    const standing = documentStanding(item);
    const expiryStatus = standing ? "OK" : getExpiryStatus(item.expiryDate);
    return {
      id: item.id,
      name: item.name,
      issuer: item.issuer,
      referenceNumber: item.referenceNumber,
      addedByUserId: item.addedByUserId,
      issueDate: formatDate(item.issueDate),
      expiryDate: formatDate(item.expiryDate),
      employeeVisible: item.employeeVisible,
      expiryStatus,
      standing,
      hasAttachment: Boolean(item.storageKey),
      downloadHref: item.storageKey
        ? `/people/employees/${employeeId}/credentials/${item.id}/attachment`
        : null,
      mimeType: item.mimeType,
      storedFileId: item.storedFileId,
      versions: item.storedFileId
        ? (versionChains.get(item.storedFileId) ?? [])
        : [],
    };
  });

  const mappedTraining: TrainingListItem[] = replacedLast(trainingRecords).map((item) => {
    const standing = documentStanding(item);
    const expiryStatus = standing ? "OK" : getExpiryStatus(item.expiryDate);
    return {
      id: item.id,
      courseName: item.courseName,
      provider: item.provider,
      completedAt: formatDate(item.completedAt)!,
      expiryDate: formatDate(item.expiryDate),
      employeeVisible: item.employeeVisible,
      expiryStatus,
      standing,
      hasAttachment: Boolean(item.storageKey),
      downloadHref: item.storageKey
        ? `/people/employees/${employeeId}/training/${item.id}/attachment`
        : null,
      mimeType: item.mimeType,
      storedFileId: item.storedFileId,
      versions: item.storedFileId
        ? (versionChains.get(item.storedFileId) ?? [])
        : [],
    };
  });

  const mappedQualifications: QualificationDocumentListItem[] =
    sortQualificationDocumentsByAuthority(
      qualifications.map((item) => ({
        id: item.id,
        title: item.title,
        documentType: item.documentType,
        qualificationSubtype: item.qualificationSubtype,
        degreeType: item.degreeType,
        customTypeLabel: item.customTypeLabel,
        programme: item.programme,
        awardClass: item.awardClass,
        inProgress: item.inProgress,
        issuer: item.issuer,
        issueDate: formatDate(item.issueDate),
        year: item.year,
        employeeVisible: item.employeeVisible,
        notes: options?.selfServiceOnly ? null : item.notes,
        hasAttachment: Boolean(item.storageKey),
        downloadHref: item.storageKey
          ? `/people/employees/${employeeId}/qualifications/${item.id}/file`
          : null,
        mimeType: item.mimeType,
        storedFileId: item.storedFileId,
        versions: item.storedFileId
          ? (versionChains.get(item.storedFileId) ?? [])
          : [],
        entries: item.entries,
      })),
    );

  return {
    credentials: mappedCredentials,
    trainingRecords: mappedTraining,
    qualifications: mappedQualifications,
    expiringCredentialCount: mappedCredentials.filter(
      (item) => item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
    ).length,
    expiringTrainingCount: mappedTraining.filter(
      (item) => item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
    ).length,
  };
}

export async function countExpiringEmployeeFileItems(
  employeeId: string,
): Promise<number> {
  const extras = await getEmployeeFileExtras(employeeId, {
    selfServiceOnly: true,
  });
  return extras.expiringCredentialCount + extras.expiringTrainingCount;
}
