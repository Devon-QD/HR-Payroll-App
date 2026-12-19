import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  canEditRecord,
  canSeeRecord,
  canUseLinkTarget,
  recordVisibilityWhere,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";
import {
  LINK_RELATION_INVERSE_LABELS,
  LINK_RELATION_LABELS,
  LINK_TARGET_LABELS,
  coerceLinkRelation,
  type LinkRelation,
  type LinkTargetType,
} from "@/src/modules/registry/lib/registry-rules";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * Links from a reference to other records: another reference, an employee,
 * a contract, a department, an asset, a pay run or a recurring pay item.
 *
 * - Linking needs edit rights on the reference and the module permission for
 *   the target (e.g. payroll.view for a pay run).
 * - Names of linked records are only shown to people with that permission.
 * - Removing a link keeps the row (with who and why) as history; a record
 *   under legal hold keeps its links.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type LinkTarget = { type: LinkTargetType; id: string; label: string; secondary: string | null; href: string | null };

function personName(row: { firstName: string; lastName: string; preferredName: string | null }): string {
  return `${row.preferredName?.trim() || row.firstName} ${row.lastName}`.trim();
}

/** Looks up a target inside the organisation; null when it does not exist there. */
export async function resolveLinkTarget(
  db: Db,
  organizationId: string,
  type: LinkTargetType,
  id: string,
): Promise<LinkTarget | null> {
  switch (type) {
    case "EMPLOYEE": {
      const row = await db.employee.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true },
      });
      return row ? { type, id, label: personName(row), secondary: row.employeeNumber, href: `/people/employees/${row.id}` } : null;
    }
    case "CONTRACT": {
      const row = await db.employmentContract.findFirst({
        where: { id, employee: { organizationId } },
        select: {
          id: true,
          contractNumber: true,
          contractType: true,
          employeeId: true,
          employee: { select: { firstName: true, lastName: true, preferredName: true } },
        },
      });
      return row
        ? {
            type,
            id,
            label: `${row.contractNumber ?? "Contract"} · ${personName(row.employee)}`,
            secondary: String(row.contractType).replaceAll("_", " ").toLowerCase(),
            href: `/people/employees/${row.employeeId}/contracts/${row.id}`,
          }
        : null;
    }
    case "DEPARTMENT": {
      const row = await db.department.findFirst({ where: { id, organizationId }, select: { id: true, name: true, code: true } });
      return row ? { type, id, label: row.name, secondary: row.code, href: `/people/structure/departments/${row.id}` } : null;
    }
    case "ASSET": {
      // The viewer's asset scope applies (fails closed without a session).
      const scope = await assetWhereFor("view");
      const row = await db.asset.findFirst({
        where: { AND: [{ id, organizationId }, scope] },
        select: { id: true, assetNumber: true, manufacturer: true, modelName: true, description: true },
      });
      return row
        ? {
            type,
            id,
            label: row.assetNumber,
            secondary: [row.manufacturer, row.modelName].filter(Boolean).join(" ") || row.description || null,
            href: `/assets/${row.id}`,
          }
        : null;
    }
    case "PAY_RUN": {
      const row = await db.payRun.findFirst({
        where: { id, organizationId },
        select: { id: true, runNumber: true, status: true, payrollPeriod: { select: { name: true } } },
      });
      return row
        ? { type, id, label: `${row.payrollPeriod.name} · ${row.runNumber}`, secondary: String(row.status).toLowerCase(), href: `/payroll/runs/${row.id}` }
        : null;
    }
    case "PAYROLL_RECURRING_ITEM": {
      const row = await db.employeePayrollRecurringItem.findFirst({
        where: { id, organizationId },
        select: {
          id: true,
          employeeId: true,
          definition: { select: { name: true, code: true } },
          employee: { select: { firstName: true, lastName: true, preferredName: true } },
        },
      });
      return row
        ? {
            type,
            id,
            label: `${row.definition.name} · ${personName(row.employee)}`,
            secondary: row.definition.code,
            href: `/people/employees/${row.employeeId}/payroll`,
          }
        : null;
    }
    case "REGISTRY_RECORD": {
      const row = await db.registryRecord.findFirst({
        where: { id, organizationId },
        select: { id: true, referenceNumber: true, subject: true },
      });
      return row ? { type, id, label: row.referenceNumber ?? "Draft reference", secondary: row.subject, href: `/registry/${row.id}` } : null;
    }
  }
}

async function loadEditableRecord(db: Db, viewer: RegistryViewer, recordId: string) {
  const record = await db.registryRecord.findFirst({ where: { id: recordId, organizationId: viewer.organizationId } });
  if (!record || !canSeeRecord(viewer, record)) throw new RegistryError("We couldn't find this reference. It may have been deleted — refresh the page.");
  if (!canEditRecord(viewer, record)) throw new RegistryError("You don't have access to change the links of this reference. Ask a Registry manager if you need it.");
  return record;
}

export async function addLink(
  viewer: RegistryViewer,
  input: { recordId: string; targetType: LinkTargetType; targetId: string; relation?: LinkRelation; note?: string | null },
  meta: Partial<AuditRequestMetadata>,
  db?: Prisma.TransactionClient,
): Promise<{ linkId: string; target: LinkTarget }> {
  const run = async (tx: Prisma.TransactionClient) => {
    const record = await loadEditableRecord(tx, viewer, input.recordId);
    if (!canUseLinkTarget(viewer, input.targetType)) {
      throw new RegistryError(`You do not have access to link a ${LINK_TARGET_LABELS[input.targetType].toLowerCase()}.`);
    }
    if (input.targetType === "REGISTRY_RECORD" && input.targetId === record.id) {
      throw new RegistryError("A reference cannot be linked to itself.");
    }
    const target = await resolveLinkTarget(tx, viewer.organizationId, input.targetType, input.targetId);
    if (!target) throw new RegistryError("We couldn't find the record you chose to link. It may have been removed — refresh the page and choose again.");
    if (input.targetType === "REGISTRY_RECORD") {
      const other = await tx.registryRecord.findFirst({ where: { id: input.targetId, organizationId: viewer.organizationId } });
      if (!other || !canSeeRecord(viewer, other)) throw new RegistryError("We couldn't find the record you chose to link. It may have been removed — refresh the page and choose again.");
    }
    const existing = await tx.registryLink.findFirst({
      where: { recordId: record.id, targetType: input.targetType, targetId: input.targetId, removedAt: null },
      select: { id: true },
    });
    if (existing) throw new RegistryError("These are already linked.");
    const relation = coerceLinkRelation(input.relation);
    const note = input.note?.trim().slice(0, 500) || null;
    const link = await tx.registryLink.create({
      data: {
        organizationId: viewer.organizationId,
        recordId: record.id,
        targetType: input.targetType,
        targetId: input.targetId,
        relation,
        note,
        createdByUserId: viewer.userId,
      },
      select: { id: true },
    });
    const summary = `${LINK_RELATION_LABELS[relation]} ${LINK_TARGET_LABELS[input.targetType].toLowerCase()} ${target.label}`;
    await tx.registryRecordActivity.create({
      data: { organizationId: viewer.organizationId, recordId: record.id, kind: "LINK_ADDED", message: summary, userId: viewer.userId },
    });
    if (input.targetType === "REGISTRY_RECORD") {
      await tx.registryRecordActivity.create({
        data: {
          organizationId: viewer.organizationId,
          recordId: input.targetId,
          kind: "LINK_ADDED",
          message: `${LINK_RELATION_INVERSE_LABELS[relation]} ${record.referenceNumber ?? "a draft reference"}`,
          userId: viewer.userId,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "LINK",
      entityType: "RegistryLink",
      entityId: link.id,
      description: `${record.referenceNumber ?? "Draft"}: ${summary}`,
    });
    return { linkId: link.id, target };
  };
  if (db) return run(db);
  try {
    return await prisma.$transaction(run);
  } catch (error) {
    // Two people linking the same pair at once: the partial unique index wins.
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002") {
      throw new RegistryError("These are already linked.");
    }
    throw error;
  }
}

export async function removeLink(
  viewer: RegistryViewer,
  linkId: string,
  reason: string,
  meta: Partial<AuditRequestMetadata>,
): Promise<string> {
  const why = reason.trim();
  if (why.length < 5) throw new RegistryError("Give the reason for removing the link.");
  return prisma.$transaction(async (tx) => {
    const link = await tx.registryLink.findFirst({
      where: { id: linkId, organizationId: viewer.organizationId, removedAt: null },
    });
    if (!link) throw new RegistryError("We couldn't find this link. It may have been deleted — refresh the page.");
    const record = await loadEditableRecord(tx, viewer, link.recordId);
    if (record.legalHold) throw new RegistryError("This reference is on legal hold, so its links can't be removed. Ask a Registry manager to lift the hold first.");
    const target = canUseLinkTarget(viewer, link.targetType as LinkTargetType)
      ? await resolveLinkTarget(tx, viewer.organizationId, link.targetType as LinkTargetType, link.targetId)
      : null;
    await tx.registryLink.update({
      where: { id: link.id },
      data: { removedAt: new Date(), removedByUserId: viewer.userId, removeReason: why },
    });
    const label = `${LINK_TARGET_LABELS[link.targetType as LinkTargetType].toLowerCase()} ${target?.label ?? ""}`.trim();
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId: record.id,
        kind: "LINK_REMOVED",
        message: `Link to ${label} removed`,
        reason: why,
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "UNLINK",
      entityType: "RegistryLink",
      entityId: link.id,
      description: `${record.referenceNumber ?? "Draft"}: removed link to ${label}: ${why}`,
    });
    return record.id;
  });
}

export type RecordLinkRow = {
  linkId: string;
  direction: "out" | "in";
  relationLabel: string;
  type: LinkTargetType;
  typeLabel: string;
  /** Null when the viewer may not see the linked record's name. */
  target: LinkTarget | null;
  note: string | null;
  createdAt: Date;
};

/**
 * Links on a reference page: its own links (out) and other references that
 * link to it (in, only those the viewer can see).
 */
export async function listRecordLinks(viewer: RegistryViewer, recordId: string): Promise<RecordLinkRow[]> {
  const [outgoing, incoming] = await Promise.all([
    prisma.registryLink.findMany({
      where: { organizationId: viewer.organizationId, recordId, removedAt: null },
      orderBy: { createdAt: "asc" },
    }),
    prisma.registryLink.findMany({
      where: {
        organizationId: viewer.organizationId,
        targetType: "REGISTRY_RECORD",
        targetId: recordId,
        removedAt: null,
        record: recordVisibilityWhere(viewer),
      },
      include: { record: { select: { id: true, referenceNumber: true, subject: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const rows: RecordLinkRow[] = [];
  for (const link of outgoing) {
    const type = link.targetType as LinkTargetType;
    let target: LinkTarget | null = null;
    if (canUseLinkTarget(viewer, type)) {
      target = await resolveLinkTarget(prisma, viewer.organizationId, type, link.targetId);
      if (target && type === "REGISTRY_RECORD") {
        const other = await prisma.registryRecord.findFirst({ where: { AND: [{ id: link.targetId }, recordVisibilityWhere(viewer)] }, select: { id: true } });
        if (!other) target = null;
      }
    }
    rows.push({
      linkId: link.id,
      direction: "out",
      relationLabel: LINK_RELATION_LABELS[coerceLinkRelation(link.relation)],
      type,
      typeLabel: LINK_TARGET_LABELS[type],
      target,
      note: link.note,
      createdAt: link.createdAt,
    });
  }
  for (const link of incoming) {
    rows.push({
      linkId: link.id,
      direction: "in",
      relationLabel: LINK_RELATION_INVERSE_LABELS[coerceLinkRelation(link.relation)],
      type: "REGISTRY_RECORD",
      typeLabel: LINK_TARGET_LABELS.REGISTRY_RECORD,
      target: {
        type: "REGISTRY_RECORD",
        id: link.record.id,
        label: link.record.referenceNumber ?? "Draft reference",
        secondary: link.record.subject,
        href: `/registry/${link.record.id}`,
      },
      note: link.note,
      createdAt: link.createdAt,
    });
  }
  return rows;
}

/** Live links in either direction (blocks permanent removal). */
export async function countLiveLinks(db: Db, organizationId: string, recordId: string): Promise<number> {
  return db.registryLink.count({
    where: {
      organizationId,
      removedAt: null,
      OR: [{ recordId }, { targetType: "REGISTRY_RECORD", targetId: recordId }],
    },
  });
}

export type TargetReferenceRow = {
  linkId: string;
  recordId: string;
  reference: string;
  subject: string;
  typeName: string;
  issuanceStatus: string;
  approvalStatus: string;
  relationLabel: string;
  /** The viewer may remove this link (edit rights, not under legal hold). */
  editable: boolean;
  /** Which of the module's records it is linked to (e.g. a contract on an employee page). */
  via: { type: LinkTargetType; label: string } | null;
  createdAt: Date;
};

/**
 * References linked to records of a module (for the References card on an
 * employee, asset, department or pay run page). Only references the viewer
 * may see are listed.
 */
export async function listTargetReferences(
  viewer: RegistryViewer,
  targets: { type: LinkTargetType; id: string; via?: string | null }[],
): Promise<TargetReferenceRow[]> {
  if (targets.length === 0) return [];
  const links = await prisma.registryLink.findMany({
    where: {
      organizationId: viewer.organizationId,
      removedAt: null,
      OR: targets.map((target) => ({ targetType: target.type, targetId: target.id })),
      record: recordVisibilityWhere(viewer),
    },
    include: {
      record: {
        select: {
          id: true,
          referenceNumber: true,
          subject: true,
          issuanceStatus: true,
          approvalStatus: true,
          createdByUserId: true,
          archivedAt: true,
          deletedAt: true,
          legalHold: true,
          referenceType: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const viaByKey = new Map(targets.map((target) => [`${target.type}:${target.id}`, target.via ?? null]));
  return links.map((link) => {
    const via = viaByKey.get(`${link.targetType}:${link.targetId}`) ?? null;
    return {
      linkId: link.id,
      recordId: link.record.id,
      reference: link.record.referenceNumber ?? "Draft",
      subject: link.record.subject,
      typeName: link.record.referenceType.name,
      issuanceStatus: link.record.issuanceStatus,
      approvalStatus: link.record.approvalStatus,
      relationLabel: LINK_RELATION_LABELS[coerceLinkRelation(link.relation)],
      editable: canEditRecord(viewer, link.record) && !link.record.legalHold,
      via: via ? { type: link.targetType as LinkTargetType, label: via } : null,
      createdAt: link.createdAt,
    };
  });
}

/** Picker search for the "Link to…" dialog; only kinds the viewer may use. */
export async function searchLinkTargets(
  viewer: RegistryViewer,
  type: LinkTargetType,
  query: string,
): Promise<LinkTarget[]> {
  if (!canUseLinkTarget(viewer, type)) return [];
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const organizationId = viewer.organizationId;
  const contains = { contains: q, mode: "insensitive" as const };
  const take = 10;
  let ids: string[] = [];
  switch (type) {
    case "EMPLOYEE":
      ids = (
        await prisma.employee.findMany({
          where: {
            organizationId,
            deletedAt: null,
            OR: [{ firstName: contains }, { lastName: contains }, { preferredName: contains }, { employeeNumber: contains }],
          },
          select: { id: true },
          orderBy: { lastName: "asc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "CONTRACT":
      ids = (
        await prisma.employmentContract.findMany({
          where: {
            employee: { organizationId, deletedAt: null },
            OR: [
              { contractNumber: contains },
              { employee: { OR: [{ firstName: contains }, { lastName: contains }, { employeeNumber: contains }] } },
            ],
          },
          select: { id: true },
          orderBy: { startDate: "desc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "DEPARTMENT":
      ids = (
        await prisma.department.findMany({
          where: { organizationId, OR: [{ name: contains }, { code: contains }] },
          select: { id: true },
          orderBy: { name: "asc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "ASSET":
      ids = (
        await prisma.asset.findMany({
          where: {
            AND: [
              { organizationId },
              await assetWhereFor("view"),
              {
                OR: [{ assetNumber: contains }, { assetTag: contains }, { serialNumber: contains }, { modelName: contains }, { description: contains }],
              },
            ],
          },
          select: { id: true },
          orderBy: { assetNumber: "asc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "PAY_RUN":
      ids = (
        await prisma.payRun.findMany({
          where: { organizationId, OR: [{ runNumber: contains }, { payrollPeriod: { name: contains } }] },
          select: { id: true },
          orderBy: { createdAt: "desc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "PAYROLL_RECURRING_ITEM":
      ids = (
        await prisma.employeePayrollRecurringItem.findMany({
          where: {
            organizationId,
            OR: [
              { definition: { OR: [{ name: contains }, { code: contains }] } },
              { employee: { OR: [{ firstName: contains }, { lastName: contains }, { employeeNumber: contains }] } },
            ],
          },
          select: { id: true },
          orderBy: { createdAt: "desc" },
          take,
        })
      ).map((row) => row.id);
      break;
    case "REGISTRY_RECORD":
      ids = (
        await prisma.registryRecord.findMany({
          where: {
            AND: [
              recordVisibilityWhere(viewer),
              { OR: [{ referenceNumber: contains }, { normalizedReference: contains }, { subject: contains }] },
            ],
          },
          select: { id: true },
          orderBy: { createdAt: "desc" },
          take,
        })
      ).map((row) => row.id);
      break;
  }
  const resolved = await Promise.all(ids.map((id) => resolveLinkTarget(prisma, organizationId, type, id)));
  return resolved.filter((row): row is LinkTarget => row !== null);
}
