import "server-only";

import { prisma } from "@/lib/prisma";
import { jobDescriptionFileKind } from "@/src/modules/hr/lib/job-description-file-rules";

export type JobDescriptionFileView = {
  id: string;
  positionId: string;
  versionNumber: number;
  isCurrent: boolean;
  fileName: string;
  kind: string;
  fileSize: number | null;
  note: string | null;
  uploadedAt: string;
  uploadedBy: string | null;
  href: string;
};

export function jobDescriptionFileHref(positionId: string, fileId: string): string {
  return `/people/structure/positions/${positionId}/job-description/${fileId}`;
}

/** Every version for a position, newest first. */
export async function getPositionJobDescriptionFiles(positionId: string): Promise<JobDescriptionFileView[]> {
  const rows = await prisma.positionJobDescriptionFile.findMany({
    where: { positionId },
    orderBy: { versionNumber: "desc" },
    select: {
      id: true,
      positionId: true,
      versionNumber: true,
      isCurrent: true,
      note: true,
      uploadedAt: true,
      storedFile: { select: { fileName: true, mimeType: true, fileSize: true, uploadedBy: { select: { firstName: true, lastName: true } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    positionId: r.positionId,
    versionNumber: r.versionNumber,
    isCurrent: r.isCurrent,
    fileName: r.storedFile.fileName,
    kind: jobDescriptionFileKind(r.storedFile.mimeType),
    fileSize: r.storedFile.fileSize,
    note: r.note,
    uploadedAt: r.uploadedAt.toISOString(),
    uploadedBy: r.storedFile.uploadedBy ? `${r.storedFile.uploadedBy.firstName} ${r.storedFile.uploadedBy.lastName}`.trim() : null,
    href: jobDescriptionFileHref(r.positionId, r.id),
  }));
}

/** The current version for each of these positions. */
export async function getCurrentJobDescriptionFiles(positionIds: string[]): Promise<Map<string, JobDescriptionFileView>> {
  const ids = [...new Set(positionIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const rows = await prisma.positionJobDescriptionFile.findMany({
    where: { positionId: { in: ids }, isCurrent: true },
    select: {
      id: true,
      positionId: true,
      versionNumber: true,
      isCurrent: true,
      note: true,
      uploadedAt: true,
      storedFile: { select: { fileName: true, mimeType: true, fileSize: true, uploadedBy: { select: { firstName: true, lastName: true } } } },
    },
  });
  return new Map(
    rows.map((r) => [
      r.positionId,
      {
        id: r.id,
        positionId: r.positionId,
        versionNumber: r.versionNumber,
        isCurrent: true,
        fileName: r.storedFile.fileName,
        kind: jobDescriptionFileKind(r.storedFile.mimeType),
        fileSize: r.storedFile.fileSize,
        note: r.note,
        uploadedAt: r.uploadedAt.toISOString(),
        uploadedBy: r.storedFile.uploadedBy ? `${r.storedFile.uploadedBy.firstName} ${r.storedFile.uploadedBy.lastName}`.trim() : null,
        href: jobDescriptionFileHref(r.positionId, r.id),
      },
    ]),
  );
}

/** An employee's position (current assignment first, then the record) and its current job description. */
export async function getEmployeeJobDescription(employeeId: string) {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      position: { select: { id: true, title: true, department: { select: { name: true } } } },
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: { position: { select: { id: true, title: true, department: { select: { name: true } } } } },
      },
    },
  });
  const position = employee?.assignments[0]?.position ?? employee?.position ?? null;
  if (!position) return { position: null, file: null };
  const files = await getCurrentJobDescriptionFiles([position.id]);
  return { position: { id: position.id, title: position.title, department: position.department.name }, file: files.get(position.id) ?? null };
}

/** Position ids an employee holds now (record and current assignment). */
export async function heldPositionIds(employeeId: string | null): Promise<string[]> {
  if (!employeeId) return [];
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { positionId: true, assignments: { where: { isCurrent: true }, select: { positionId: true } } },
  });
  return [employee?.positionId, ...(employee?.assignments.map((a) => a.positionId) ?? [])].filter((v): v is string => Boolean(v));
}
