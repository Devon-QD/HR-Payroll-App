"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SickListState = { status: "idle" | "error" | "success"; message: string };

const NO_ORG =
  "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function context(permission: string) {
  const actor = await requireActor(permission);
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: NO_ORG } as const;
  return { userId: actor.actor.userId, organizationId } as const;
}

function percent(raw: string, label: string): { value: number | null; error?: string } {
  if (raw === "") return { value: null };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) return { value: null, error: `${label}: enter 0 to 100.` };
  return { value: Math.round(value * 100) / 100 };
}

// ---------------------------------------------------------------------------
// Pay classes (Settings → Leave → Sick pay classes). leave.manage.
// ---------------------------------------------------------------------------

/** Add a pay class, or change one. Audited. */
export async function saveSickPayClass(_previous: SickListState, formData: FormData): Promise<SickListState> {
  const ctx = await context("leave.manage");
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id") || null;
  const name = text(formData, "name");
  if (name.length < 2 || name.length > 60) return { status: "error", message: "Give the pay class a name of 2 to 60 characters." };
  const pay = percent(text(formData, "payPercent"), "Pay");
  if (pay.error || pay.value == null) return { status: "error", message: pay.error ?? "Pay: enter 0 to 100." };
  const nisSupported = formData.get("nisSupported") === "on";
  const topUp = percent(text(formData, "topUpToPercent"), "Top up to");
  if (topUp.error) return { status: "error", message: topUp.error };
  if (topUp.value != null && !nisSupported) return { status: "error", message: "A top-up is only for NIS-supported days. Tick NIS-supported, or clear the top-up." };
  const colourRaw = text(formData, "colour");
  const colour = /^#[0-9a-fA-F]{6}$/.test(colourRaw) ? colourRaw.toLowerCase() : null;
  const values = {
    name,
    colour,
    payPercent: pay.value,
    nisSupported,
    topUpToPercent: topUp.value,
    countsAsService: formData.get("countsAsService") === "on",
    isActive: id ? formData.get("isActive") === "on" : true,
  };
  const clash = await prisma.sickPayClass.findFirst({
    where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (clash) return { status: "error", message: `There is already a pay class called "${name}".` };
  const metadata = await getAuditRequestMetadata(formData);
  const data = { ...values, payPercent: new Prisma.Decimal(values.payPercent), topUpToPercent: values.topUpToPercent == null ? null : new Prisma.Decimal(values.topUpToPercent) };

  if (!id) {
    const last = await prisma.sickPayClass.aggregate({ where: { organizationId: ctx.organizationId }, _max: { sortOrder: true } });
    await prisma.$transaction(async (tx) => {
      const created = await tx.sickPayClass.create({ data: { organizationId: ctx.organizationId, ...data, sortOrder: (last._max.sortOrder ?? 0) + 10 }, select: { id: true } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "SickPayClass", entityId: created.id, description: `Added the sick pay class "${name}".`, newValues: values, ...metadata });
    });
    revalidatePath("/people/leave/sick-pay-classes");
    return { status: "success", message: `"${name}" added.` };
  }

  const before = await prisma.sickPayClass.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!before) return { status: "error", message: "We couldn't find this pay class. It may have been deleted — refresh the page." };
  if (!values.isActive && before.isActive) {
    const inUse = await prisma.sickPolicyStage.count({ where: { payClassId: id, version: { status: "DRAFT" } } });
    if (inUse > 0) return { status: "error", message: `"${before.name}" is used by a draft policy. Change that draft first.` };
  }
  await prisma.$transaction(async (tx) => {
    await tx.sickPayClass.update({ where: { id }, data });
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "SickPayClass",
      entityId: id,
      description: `Changed the sick pay class "${before.name}".`,
      oldValues: { name: before.name, colour: before.colour, payPercent: Number(before.payPercent), nisSupported: before.nisSupported, topUpToPercent: before.topUpToPercent == null ? null : Number(before.topUpToPercent), countsAsService: before.countsAsService, isActive: before.isActive },
      newValues: values,
      ...metadata,
    });
  });
  revalidatePath("/people/leave/sick-pay-classes");
  revalidatePath("/people/leave/sick-policies");
  return { status: "success", message: "Saved." };
}

/** Delete a pay class no policy uses (drafts included). */
export async function deleteSickPayClass(_previous: SickListState, formData: FormData): Promise<SickListState> {
  const ctx = await context("leave.manage");
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id");
  const row = await prisma.sickPayClass.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { name: true, _count: { select: { stages: true } } } });
  if (!row) return { status: "success", message: "Already deleted." };
  const allowedBy = await prisma.sickPolicyVersion.count({ where: { allowedPayClassIds: { has: id }, policy: { organizationId: ctx.organizationId } } });
  if (row._count.stages > 0 || allowedBy > 0) {
    return { status: "error", message: `"${row.name}" is used by a sick leave policy. Switch it off instead, so it can't be chosen again.` };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.sickPayClass.delete({ where: { id } });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "DELETE", entityType: "SickPayClass", entityId: id, description: `Deleted the sick pay class "${row.name}".`, oldValues: { name: row.name }, ...metadata });
  });
  revalidatePath("/people/leave/sick-pay-classes");
  return { status: "success", message: `"${row.name}" deleted.` };
}

// ---------------------------------------------------------------------------
// Collective agreements (Settings → People & HR). people.manage.
// ---------------------------------------------------------------------------

/** Add a collective agreement, or change one. Audited. */
export async function saveCollectiveAgreement(_previous: SickListState, formData: FormData): Promise<SickListState> {
  const ctx = await context("people.manage");
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id") || null;
  const name = text(formData, "name");
  const code = text(formData, "code") || null;
  const description = text(formData, "description") || null;
  if (name.length < 2 || name.length > 120) return { status: "error", message: "Give the agreement a name of 2 to 120 characters." };
  if (code && code.length > 30) return { status: "error", message: "Keep the code under 30 characters." };
  if (description && description.length > 500) return { status: "error", message: "Keep the description under 500 characters." };
  const isActive = id ? formData.get("isActive") === "on" : true;
  const clash = await prisma.collectiveAgreement.findFirst({
    where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (clash) return { status: "error", message: `There is already an agreement called "${name}".` };
  const metadata = await getAuditRequestMetadata(formData);
  if (!id) {
    await prisma.$transaction(async (tx) => {
      const created = await tx.collectiveAgreement.create({ data: { organizationId: ctx.organizationId, name, code, description }, select: { id: true } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "CollectiveAgreement", entityId: created.id, description: `Added the collective agreement "${name}".`, newValues: { name, code, description }, ...metadata });
    });
    revalidatePath("/people/collective-agreements");
    return { status: "success", message: `"${name}" added. Contracts can now name it.` };
  }
  const before = await prisma.collectiveAgreement.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { name: true, code: true, description: true, isActive: true } });
  if (!before) return { status: "error", message: "We couldn't find this agreement. It may have been deleted — refresh the page." };
  await prisma.$transaction(async (tx) => {
    await tx.collectiveAgreement.update({ where: { id }, data: { name, code, description, isActive } });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "CollectiveAgreement", entityId: id, description: `Changed the collective agreement "${before.name}".`, oldValues: before, newValues: { name, code, description, isActive }, ...metadata });
  });
  revalidatePath("/people/collective-agreements");
  return { status: "success", message: "Saved." };
}

/** Delete an agreement no contract or policy names. */
export async function deleteCollectiveAgreement(_previous: SickListState, formData: FormData): Promise<SickListState> {
  const ctx = await context("people.manage");
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id");
  const row = await prisma.collectiveAgreement.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { name: true, _count: { select: { contracts: true } } } });
  if (!row) return { status: "success", message: "Already deleted." };
  const scoped = await prisma.sickPolicyScope.count({ where: { kind: "COLLECTIVE_AGREEMENT", value: id } });
  if (row._count.contracts > 0 || scoped > 0) {
    const why = [row._count.contracts > 0 ? `${row._count.contracts} contract${row._count.contracts === 1 ? "" : "s"}` : null, scoped > 0 ? "a sick leave policy" : null].filter(Boolean).join(" and ");
    return { status: "error", message: `"${row.name}" is named by ${why}. Switch it off instead, so it can't be chosen again.` };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.collectiveAgreement.delete({ where: { id } });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "DELETE", entityType: "CollectiveAgreement", entityId: id, description: `Deleted the collective agreement "${row.name}".`, oldValues: { name: row.name }, ...metadata });
  });
  revalidatePath("/people/collective-agreements");
  return { status: "success", message: `"${row.name}" deleted.` };
}
