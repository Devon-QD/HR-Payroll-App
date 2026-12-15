"use server";

/**
 * Pay engine: Payroll → Hours → Upload. Reads an Excel or CSV file of a
 * month's hours, shows what it would do person by person, then saves.
 */
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { checkHoursUpload, saveHoursUpload, type UploadCheck } from "@/src/modules/payroll/services/hours-upload";
import { MAX_SPREADSHEET_BYTES, spreadsheetToCsv } from "@/src/modules/registry/lib/import-xlsx";

type Refusal = { ok: false; message: string };
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

async function uploader(periodKey: unknown) {
  const access = await requireActor("payroll.manage");
  if (!access.ok) return { ok: false as const, message: access.message };
  if (typeof periodKey !== "string" || !PERIOD.test(periodKey)) return { ok: false as const, message: "Pick a month." };
  const organization = await resolvePayrollOrganization({ actorUserId: access.actor.userId });
  return { ok: true as const, organizationId: organization.id, userId: access.actor.userId, periodKey };
}

export type HoursUploadRead = { ok: true; csv: string; fileName: string; check: UploadCheck };

export async function readHoursUpload(formData: FormData): Promise<HoursUploadRead | Refusal> {
  const who = await uploader(formData.get("periodKey"));
  if (!who.ok) return who;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a file." };
  if (file.size > MAX_SPREADSHEET_BYTES) return { ok: false, message: "The file is larger than 5 MB." };
  let csv: string;
  try {
    if (/\.xlsx$/i.test(file.name)) csv = (await spreadsheetToCsv(await file.arrayBuffer())).csv;
    else if (/\.csv$/i.test(file.name)) csv = (await file.text()).replace(/^﻿/, "");
    else return { ok: false, message: "Choose an Excel (.xlsx) or CSV file." };
  } catch {
    return { ok: false, message: "This file could not be read." };
  }
  const result = await checkHoursUpload(who.organizationId, who.periodKey, csv);
  if ("problem" in result) return { ok: false, message: result.problem };
  return { ok: true, csv, fileName: file.name.slice(0, 200), check: result.check };
}

export async function saveHoursFile(input: {
  periodKey: string;
  csv: string;
  fileName: string;
  confirmLong: boolean;
  submit: boolean;
  expected: number;
}): Promise<{ ok: boolean; message: string }> {
  const who = await uploader(input?.periodKey);
  if (!who.ok) return who;
  if (typeof input.csv !== "string" || input.csv.length > 8_000_000 || typeof input.fileName !== "string" || !Number.isInteger(input.expected)) {
    return { ok: false, message: "The file could not be read. Choose it again." };
  }
  const result = await saveHoursUpload({
    organizationId: who.organizationId,
    userId: who.userId,
    periodKey: who.periodKey,
    csv: input.csv,
    fileName: input.fileName.slice(0, 200),
    confirmLong: input.confirmLong === true,
    submit: input.submit === true,
    expected: input.expected,
    audit: await getAuditRequestMetadata(),
  }).catch((error: unknown) => ({ ok: false, message: error instanceof Error && error.message.startsWith("Hours changed") ? error.message : "The hours could not be saved. Try again." }));
  if (result.ok) {
    revalidatePath("/payroll/hours");
    revalidatePath("/payroll/hours/[employeeId]", "page");
  }
  return result;
}
