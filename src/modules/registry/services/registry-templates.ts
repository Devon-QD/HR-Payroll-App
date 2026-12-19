import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { formatDisplayDate } from "@/src/lib/format";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { canSeeRecord, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { isPlaceholder, placeholdersIn, type TemplateValues } from "@/src/modules/registry/lib/document-templates";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

type Meta = Partial<AuditRequestMetadata>;

const MAX_BODY = 20_000;

export type TemplateInput = {
  id: string | null;
  name: string;
  referenceTypeId: string | null;
  body: string;
  requiredFields: string[];
  isActive: boolean;
};

export async function listTemplates(organizationId: string) {
  return prisma.registryDocumentTemplate.findMany({ where: { organizationId }, orderBy: [{ isActive: "desc" }, { name: "asc" }] });
}

/** Templates offered on a reference of this type. */
export async function templatesFor(organizationId: string, referenceTypeId: string) {
  return prisma.registryDocumentTemplate.findMany({
    where: { organizationId, isActive: true, OR: [{ referenceTypeId: null }, { referenceTypeId }] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function saveTemplate(viewer: RegistryViewer, input: TemplateInput, meta: Meta): Promise<string> {
  if (!viewer.canManage) throw new RegistryError("Only Registry managers can change document templates.");
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new RegistryError("Name the template, e.g. Internal memo.");
  const body = input.body.replaceAll("\r\n", "\n");
  if (!body.trim()) throw new RegistryError("Write the template text.");
  if (body.length > MAX_BODY) throw new RegistryError("The template is too long.");
  const unknown = placeholdersIn(body).filter((key) => !isPlaceholder(key));
  if (unknown.length) throw new RegistryError(`Unknown placeholder${unknown.length === 1 ? "" : "s"}: ${unknown.map((key) => `{{${key}}}`).join(", ")}.`);
  const requiredFields = [...new Set(input.requiredFields.filter(isPlaceholder))];
  if (input.referenceTypeId) {
    const type = await prisma.registryReferenceType.findFirst({ where: { id: input.referenceTypeId, organizationId: viewer.organizationId }, select: { id: true } });
    if (!type) throw new RegistryError("We couldn't find this reference type. It may have been deleted — refresh the page.");
  }
  const data = { name, referenceTypeId: input.referenceTypeId, body, requiredFields, isActive: input.isActive };
  return prisma.$transaction(async (tx) => {
    let id = input.id;
    if (id) {
      const updated = await tx.registryDocumentTemplate.updateMany({ where: { id, organizationId: viewer.organizationId }, data });
      if (updated.count !== 1) throw new RegistryError("We couldn't find this template. It may have been deleted — refresh the page.");
    } else {
      id = (await tx.registryDocumentTemplate.create({ data: { ...data, organizationId: viewer.organizationId, createdByUserId: viewer.userId } })).id;
    }
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: input.id ? "UPDATE" : "CREATE",
      entityType: "RegistryDocumentTemplate",
      entityId: id,
      description: `${input.id ? "Updated" : "Created"} document template ${name}`,
    });
    return id;
  });
}

export async function deleteTemplate(viewer: RegistryViewer, id: string, meta: Meta): Promise<void> {
  if (!viewer.canManage) throw new RegistryError("Only Registry managers can change document templates.");
  await prisma.$transaction(async (tx) => {
    const row = await tx.registryDocumentTemplate.findFirst({ where: { id, organizationId: viewer.organizationId }, select: { name: true } });
    if (!row) throw new RegistryError("We couldn't find this template. It may have been deleted — refresh the page.");
    await tx.registryDocumentTemplate.delete({ where: { id } });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "DELETE",
      entityType: "RegistryDocumentTemplate",
      entityId: id,
      description: `Deleted document template ${row.name}`,
    });
  });
}

const money = (currency: string, value: { toFixed: (digits: number) => string } | null | undefined) =>
  value == null ? null : `${currency} ${Number(value.toFixed(2)).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const personName = (row: { firstName: string; lastName: string; preferredName?: string | null } | null | undefined) =>
  row ? `${row.preferredName || row.firstName} ${row.lastName}`.trim() : null;

/**
 * Everything a template can print for one reference, from data the viewer may
 * see. Linked authorities the viewer cannot open are left out.
 */
export async function templateValues(viewer: RegistryViewer, recordId: string): Promise<{ values: TemplateValues; referenceTypeId: string } | null> {
  const record = await prisma.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId },
    include: {
      organization: { select: { name: true, legalName: true, email: true, phone: true, defaultCurrency: true } },
      referenceType: { select: { name: true } },
      department: { select: { name: true } },
      requisition: { include: { lines: { orderBy: { lineNo: "asc" } } } },
      approvalSteps: { where: { status: "APPROVED" }, orderBy: [{ round: "desc" }, { sequence: "desc" }], take: 1, select: { decidedByUserId: true } },
    },
  });
  if (!record || !canSeeRecord(viewer, record)) return null;
  const currency = record.currency ?? record.requisition?.currency ?? record.organization.defaultCurrency;
  const requesterUserId = record.requisition?.requesterUserId ?? record.createdByUserId;
  const [requester, signer, authorities] = await Promise.all([
    requesterUserId
      ? prisma.user.findUnique({
          where: { id: requesterUserId },
          select: { firstName: true, lastName: true, employee: { select: { employeeNumber: true, position: { select: { title: true } } } } },
        })
      : null,
    record.approvalSteps[0]?.decidedByUserId
      ? prisma.user.findUnique({ where: { id: record.approvalSteps[0].decidedByUserId }, select: { firstName: true, lastName: true } })
      : null,
    prisma.registryLink.findMany({
      where: { organizationId: viewer.organizationId, targetType: "REGISTRY_RECORD", targetId: recordId, relation: "AUTHORISES", removedAt: null },
      select: { record: { select: { referenceNumber: true, organizationId: true, createdByUserId: true, departmentId: true, confidentiality: true, deletedAt: true } } },
    }),
  ]);
  const contact = [record.organization.email, record.organization.phone].filter(Boolean).join(" · ");
  const values: TemplateValues = {
    organisation: record.organization.name,
    organisation_legal_name: record.organization.legalName ?? record.organization.name,
    organisation_contact: contact || null,
    reference: record.referenceNumber,
    type: record.referenceType.name,
    subject: record.subject,
    description: record.description,
    date: formatDisplayDate(record.recordDate ?? record.createdAt),
    issued_on: formatDisplayDate(record.createdAt),
    today: formatDisplayDate(new Date()),
    department: record.department?.name ?? null,
    officer: record.responsibleOfficer,
    requester: personName(requester),
    requester_job_title: requester?.employee?.position?.title ?? null,
    requester_employee_number: requester?.employee?.employeeNumber ?? null,
    decision_reference: record.decisionReference,
    authorised_by:
      authorities
        .filter((row) => !row.record.deletedAt && canSeeRecord(viewer, row.record))
        .map((row) => row.record.referenceNumber)
        .filter(Boolean)
        .join(", ") || null,
    approved_amount: money(currency, record.approvedAmount),
    estimated_amount: money(currency, record.estimatedAmount),
    funding_source: record.fundingSource,
    budget_reference: record.budgetReference ?? record.requisition?.budgetCode ?? null,
    requisition_total: record.requisition ? money(record.requisition.currency, record.requisition.totalAmount) : null,
    requisition_lines: record.requisition?.lines.length
      ? record.requisition.lines
          .map((line) => `${line.lineNo}. ${line.description} — ${line.quantity.toString()}${line.unit ? ` ${line.unit}` : ""} × ${line.unitPrice.toFixed(2)} = ${line.amount.toFixed(2)}`)
          .join("\n")
      : null,
    supplier: record.requisition?.supplier ?? null,
    signatory: personName(signer) ?? record.responsibleOfficer,
  };
  return { values, referenceTypeId: record.referenceTypeId };
}
