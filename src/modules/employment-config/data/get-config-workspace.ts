import "server-only";

import { prisma } from "@/lib/prisma";
import type { CustomFieldDefinition } from "@/src/modules/employment-config/lib/catalog";
import { type EmploymentConfigDocument, parseConfigDocument } from "@/src/modules/employment-config/lib/config-document";
import {
  type EmploymentModelRecord,
  loadEmploymentConfiguration,
} from "@/src/modules/employment-config/data/load-employment-config";

export type WorkspaceVersion = {
  id: string;
  versionNumber: number | null;
  status: string;
  changeClass: string | null;
  changes: Array<{ kind: string; text: string }>;
  note: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  createdAt: string;
};

export type WorkspaceModel = EmploymentModelRecord & { recordCount: number; reviewCount: number };
export type WorkspaceField = CustomFieldDefinition & { valueCount: number };

export type ConfigWorkspace = {
  organizationId: string;
  published: { versionNumber: number | null; document: EmploymentConfigDocument };
  draft: { document: EmploymentConfigDocument; updatedAt: string; note: string | null } | null;
  models: WorkspaceModel[];
  customFields: WorkspaceField[];
  versions: WorkspaceVersion[];
  /** Records needing a classification review (migration). */
  reviewCount: number;
};

export async function getConfigWorkspace(organizationId: string): Promise<ConfigWorkspace> {
  const configuration = await loadEmploymentConfiguration(organizationId);
  const [draftRow, versionRows, recordCounts, reviewCounts, valueCounts] = await Promise.all([
    prisma.employmentConfigVersion.findFirst({ where: { organizationId, status: "DRAFT" } }),
    prisma.employmentConfigVersion.findMany({
      where: { organizationId, status: { in: ["PUBLISHED", "SUPERSEDED", "DISCARDED"] } },
      orderBy: [{ versionNumber: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 50,
      select: {
        id: true,
        versionNumber: true,
        status: true,
        changeClass: true,
        changeSummary: true,
        note: true,
        publishedAt: true,
        publishedByUserId: true,
        createdAt: true,
      },
    }),
    prisma.employmentRecord.groupBy({ by: ["employmentModelId"], where: { organizationId }, _count: { _all: true } }),
    prisma.employmentRecord.groupBy({
      by: ["employmentModelId"],
      where: { organizationId, needsReview: true },
      _count: { _all: true },
    }),
    prisma.employmentFieldValue.groupBy({
      by: ["fieldDefinitionId"],
      where: { record: { organizationId } },
      _count: { _all: true },
    }),
  ]);
  const publisherIds = [...new Set(versionRows.map((row) => row.publishedByUserId).filter((id): id is string => Boolean(id)))];
  const publishers = publisherIds.length
    ? await prisma.user.findMany({ where: { id: { in: publisherIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const publisherName = new Map(publishers.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
  const recordsByModel = new Map(recordCounts.map((row) => [row.employmentModelId, row._count._all]));
  const reviewByModel = new Map(reviewCounts.map((row) => [row.employmentModelId, row._count._all]));
  const valuesByField = new Map(valueCounts.map((row) => [row.fieldDefinitionId, row._count._all]));

  return {
    organizationId,
    published: { versionNumber: configuration.versionNumber, document: configuration.document },
    draft: draftRow
      ? {
          document: parseConfigDocument(draftRow.document, configuration.document),
          updatedAt: draftRow.updatedAt.toISOString(),
          note: draftRow.note,
        }
      : null,
    models: configuration.models.map((model) => ({
      ...model,
      recordCount: recordsByModel.get(model.id) ?? 0,
      reviewCount: reviewByModel.get(model.id) ?? 0,
    })),
    customFields: configuration.customFields.map((field) => ({ ...field, valueCount: valuesByField.get(field.id) ?? 0 })),
    versions: versionRows.map((row) => ({
      id: row.id,
      versionNumber: row.versionNumber,
      status: row.status,
      changeClass: row.changeClass,
      changes: Array.isArray(row.changeSummary)
        ? (row.changeSummary as Array<{ kind?: unknown; text?: unknown }>).map((entry) => ({
            kind: String(entry.kind ?? ""),
            text: String(entry.text ?? ""),
          }))
        : [],
      note: row.note,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      publishedBy: row.publishedByUserId ? (publisherName.get(row.publishedByUserId) ?? null) : null,
      createdAt: row.createdAt.toISOString(),
    })),
    reviewCount: reviewCounts.reduce((total, row) => total + row._count._all, 0),
  };
}
