"use server";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export type OrganizationHolidayFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return Number.isNaN(date.getTime()) ? null : date;
}

export async function createOrganizationHoliday(
  _previousState: OrganizationHolidayFormState,
  formData: FormData,
): Promise<OrganizationHolidayFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const name = textValue(formData, "name");
  const holidayDate = parseDate(textValue(formData, "holidayDate"));
  const isRecurring = formData.get("isRecurring") === "on";
  const fieldErrors: Record<string, string> = {};

  if (name.length < 2) {
    fieldErrors.name = "Name must contain at least two characters.";
  }

  if (!holidayDate) {
    fieldErrors.holidayDate = "Enter a valid holiday date.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const created = await prisma.organizationHoliday.create({
      data: {
        organizationId: organization.id,
        name,
        holidayDate: holidayDate!,
        isRecurring,
        isActive: true,
      },
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "OrganizationHoliday",
        entityId: created.id,
        description: `Added organization holiday ${name}.`,
        newValues: {
          name,
          holidayDate: holidayDate!.toISOString().slice(0, 10),
          isRecurring,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidatePath("/people/leave/holidays");
    revalidatePath("/people/leave/calendar");
    revalidatePath("/people/leave/new");
    revalidatePath("/me/leave/new");

    return {
      status: "success",
      message: "Holiday added.",
    };
  } catch (error) {
    console.error("Unable to create organization holiday:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The holiday could not be added.",
    };
  }
}

/** Edit a holiday's name, date and whether it recurs. */
export async function updateOrganizationHoliday(
  _previousState: OrganizationHolidayFormState,
  formData: FormData,
): Promise<OrganizationHolidayFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  const id = textValue(formData, "id");
  const name = textValue(formData, "name");
  const holidayDate = parseDate(textValue(formData, "holidayDate"));
  const isRecurring = formData.get("isRecurring") === "on";
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2) fieldErrors.name = "Name must contain at least two characters.";
  if (!holidayDate) fieldErrors.holidayDate = "Enter a valid holiday date.";
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Some details need attention. Check the highlighted boxes and try again.", fieldErrors };
  }
  const organizationId = await requireSessionOrganizationId();
  const before = await prisma.organizationHoliday.findFirst({ where: { id, organizationId } });
  if (!before) {
    return { status: "error", message: "We couldn't find this holiday. It may have been deleted — refresh the page." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.organizationHoliday.update({ where: { id }, data: { name, holidayDate: holidayDate!, isRecurring } });
    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "OrganizationHoliday",
        entityId: id,
        description: `Edited organization holiday ${name}.`,
        oldValues: { name: before.name, holidayDate: before.holidayDate.toISOString().slice(0, 10), isRecurring: before.isRecurring },
        newValues: { name, holidayDate: holidayDate!.toISOString().slice(0, 10), isRecurring },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });
  revalidatePath("/people/leave/holidays");
  revalidatePath("/people/leave/calendar");
  revalidatePath("/people/leave/new");
  revalidatePath("/me/leave/new");
  return { status: "success", message: "Holiday saved." };
}

export async function deactivateOrganizationHoliday(
  _previousState: OrganizationHolidayFormState,
  formData: FormData,
): Promise<OrganizationHolidayFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const id = textValue(formData, "id");

  if (!id) {
    return {
      status: "error",
      message: "We couldn't find this holiday. It may have been deleted — refresh the page.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.organizationHoliday.update({
      where: { id, organizationId: await requireSessionOrganizationId() },
      data: { isActive: false },
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "OrganizationHoliday",
        entityId: id,
        description: "Deactivated organization holiday.",
        newValues: { isActive: false },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidatePath("/people/leave/holidays");
    revalidatePath("/people/leave/calendar");
    revalidatePath("/people/leave/new");
    revalidatePath("/me/leave/new");

    return {
      status: "success",
      message: "Holiday deactivated.",
    };
  } catch (error) {
    console.error("Unable to deactivate organization holiday:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The holiday could not be deactivated.",
    };
  }
}

const HOLIDAY_PATHS = [
  "/people/leave/holidays",
  "/people/leave/calendar",
  "/people/leave/new",
  "/me/leave/new",
];

export type AddHolidaysResult =
  | { ok: true; added: number; restored: number; skipped: number; message: string }
  | { ok: false; message: string };

/**
 * Adds several dated holidays at once (Who's Out "Holidays" drawer: a year's
 * public holidays in one go). `items` is JSON [{ date, name }]. Rows already
 * on the calendar are skipped; ones removed earlier are switched back on.
 * One audit event lists everything added.
 */
export async function addOrganizationHolidays(formData: FormData): Promise<AddHolidaysResult> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) {
    return { ok: false, message: actor.message };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(textValue(formData, "items") || "[]");
  } catch {
    return { ok: false, message: "The holiday list could not be read." };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: "Choose at least one holiday to add." };
  }
  if (raw.length > 60) {
    return { ok: false, message: "Add at most 60 holidays at a time." };
  }

  const items: { name: string; date: string; holidayDate: Date }[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const name = typeof entry?.name === "string" ? entry.name.trim().replace(/\s+/g, " ") : "";
    const date = typeof entry?.date === "string" ? entry.date.trim() : "";
    const holidayDate = parseDate(date);
    if (name.length < 2 || name.length > 80) {
      return { ok: false, message: `Give each holiday a name of 2 to 80 characters (“${name || "blank"}”).` };
    }
    if (!holidayDate) {
      return { ok: false, message: `Enter a date for ${name}.` };
    }
    const key = `${date}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ name, date, holidayDate });
  }

  const organizationId = await requireSessionOrganizationId();
  const metadata = await getAuditRequestMetadata(formData);

  const existing = await prisma.organizationHoliday.findMany({
    where: { organizationId, holidayDate: { in: items.map((i) => i.holidayDate) } },
    select: { id: true, name: true, holidayDate: true, isActive: true },
  });
  const existingByKey = new Map(
    existing.map((h) => [`${h.holidayDate.toISOString().slice(0, 10)}|${h.name.toLowerCase()}`, h]),
  );

  const toCreate = items.filter((i) => !existingByKey.has(`${i.date}|${i.name.toLowerCase()}`));
  const toRestore = items
    .map((i) => existingByKey.get(`${i.date}|${i.name.toLowerCase()}`))
    .filter((h): h is NonNullable<typeof h> => Boolean(h && !h.isActive));
  const skipped = items.length - toCreate.length - toRestore.length;

  if (toCreate.length === 0 && toRestore.length === 0) {
    return { ok: true, added: 0, restored: 0, skipped, message: "Those holidays are already on the calendar." };
  }

  const added = [...toCreate.map((i) => ({ name: i.name, holidayDate: i.date }))];
  const restored = toRestore.map((h) => ({ name: h.name, holidayDate: h.holidayDate.toISOString().slice(0, 10) }));

  await prisma.$transaction(async (tx) => {
    if (toCreate.length > 0) {
      await tx.organizationHoliday.createMany({
        data: toCreate.map((i) => ({
          organizationId,
          name: i.name,
          holidayDate: i.holidayDate,
          isRecurring: false,
          isActive: true,
        })),
        skipDuplicates: true,
      });
    }
    if (toRestore.length > 0) {
      await tx.organizationHoliday.updateMany({
        where: { organizationId, id: { in: toRestore.map((h) => h.id) } },
        data: { isActive: true },
      });
    }
    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "OrganizationHoliday",
        entityId: null,
        description: `Added ${added.length + restored.length} organization holiday${added.length + restored.length === 1 ? "" : "s"}.`,
        newValues: { added, restored },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  for (const path of HOLIDAY_PATHS) revalidatePath(path);

  const count = added.length + restored.length;
  return {
    ok: true,
    added: added.length,
    restored: restored.length,
    skipped,
    message: `${count} holiday${count === 1 ? "" : "s"} added${skipped ? `; ${skipped} already there` : ""}.`,
  };
}
