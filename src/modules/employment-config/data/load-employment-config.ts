import "server-only";

import { cache } from "react";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  buildCatalog,
  type CustomFieldDefinition,
  type FieldCatalog,
  toCustomFieldDefinition,
  type ViewerAccess,
} from "@/src/modules/employment-config/lib/catalog";
import {
  type EmploymentConfigDocument,
  type ModelLayout,
  parseConfigDocument,
} from "@/src/modules/employment-config/lib/config-document";
import type { RecordKind } from "@/src/modules/employment-config/lib/standard-fields";
import {
  buildTemplate,
  builtInConfiguration,
  fallbackLayout,
} from "@/src/modules/employment-config/lib/templates";

export type EmploymentModelRecord = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  recordKind: RecordKind;
  hasEndDate: boolean;
  legacyContractType: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
};

export type EmploymentConfiguration = {
  organizationId: string;
  /** Published document (or the built-in State Enterprise template). */
  document: EmploymentConfigDocument;
  /** null = built-in configuration (nothing published yet). */
  versionNumber: number | null;
  models: EmploymentModelRecord[];
  /** Every definition, including inactive ones (values stay readable). */
  customFields: CustomFieldDefinition[];
  catalog: FieldCatalog;
};

type Client = Prisma.TransactionClient | typeof prisma;

export function toModelRecord(row: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  recordKind: string;
  hasEndDate: boolean;
  legacyContractType: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
}): EmploymentModelRecord {
  return { ...row, recordKind: row.recordKind === "CONCURRENT" ? "CONCURRENT" : "CONTRACT" };
}

async function loadConfiguration(organizationId: string, client: Client = prisma): Promise<EmploymentConfiguration> {
  const [published, modelRows, fieldRows] = await Promise.all([
    client.employmentConfigVersion.findFirst({
      where: { organizationId, status: "PUBLISHED" },
      select: { document: true, versionNumber: true },
    }),
    client.employmentModel.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    client.employmentFieldDefinition.findMany({
      where: { organizationId },
      orderBy: [{ label: "asc" }],
    }),
  ]);
  const builtIn = builtInConfiguration();
  const document = published ? parseConfigDocument(published.document, builtIn) : builtIn;
  const customFields = fieldRows.map(toCustomFieldDefinition);
  return {
    organizationId,
    document,
    versionNumber: published?.versionNumber ?? null,
    models: modelRows.map(toModelRecord),
    customFields,
    catalog: buildCatalog(document, customFields),
  };
}

/** Published configuration for an organisation (deduped per request). */
export const getEmploymentConfiguration = cache((organizationId: string) => loadConfiguration(organizationId));

/** Uncached, optionally inside a transaction (server actions). */
export function loadEmploymentConfiguration(organizationId: string, client: Client = prisma) {
  return loadConfiguration(organizationId, client);
}

/** Layout for a model: the document's, else a safe fallback by record kind. */
export function layoutFor(
  document: EmploymentConfigDocument,
  model: Pick<EmploymentModelRecord, "code" | "recordKind">,
): ModelLayout {
  return document.models[model.code] ?? fallbackLayout(model.recordKind);
}

/** The template for an operating model (impact preview, "apply template"). */
export { buildTemplate };

/**
 * Field-level access for one viewer and one employee. Applied last and
 * never widened by configuration or views.
 */
export function viewerAccessFor(
  capabilities: Pick<UserCapabilities, "can" | "canAny" | "employeeId">,
  employeeId: string | null,
): ViewerAccess {
  const isSelf = employeeId !== null && capabilities.employeeId === employeeId;
  return {
    remuneration: isSelf || capabilities.can("contracts.remuneration.view"),
    hr: capabilities.canAny("contracts.manage", "people.manage"),
  };
}
