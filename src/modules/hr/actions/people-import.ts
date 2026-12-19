"use server";

import { revalidatePath } from "next/cache";

import { REQUIREMENT_CATALOGUE } from "@/src/core/lifecycle/requirement-catalogue";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { guessPeopleMapping, MAX_PEOPLE, PEOPLE_COLUMNS, type PeopleColumn } from "@/src/modules/hr/lib/people-import";
import { parseStanding } from "@/src/modules/hr/lib/registration";
import { checkPeopleImport, submitPeopleImport, type CheckedPerson, type ImportOptions } from "@/src/modules/hr/services/people-import";
import { parseCsv } from "@/src/modules/registry/lib/import-register";
import { MAX_SPREADSHEET_BYTES, spreadsheetToCsv } from "@/src/modules/registry/lib/import-xlsx";

type Refusal = { ok: false; message: string };
const refuse = (message: string): Refusal => ({ ok: false, message });

async function importer() {
  const session = await requireActor("people.manage");
  if (!session.ok) return refuse(session.message);
  const organizationId = await getSessionOrganizationId();
  return organizationId ? { ok: true as const, organizationId, userId: session.actor.userId } : refuse("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.");
}

export type ReadFile = { ok: true; csv: string; fileName: string; header: string[]; sample: string[]; mapping: (PeopleColumn | null)[]; lines: number };

export async function readPeopleUpload(formData: FormData): Promise<ReadFile | Refusal> {
  const who = await importer();
  if (!who.ok) return who;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return refuse("Choose a file.");
  if (file.size > MAX_SPREADSHEET_BYTES) return refuse("The file is larger than 5 MB.");
  let csv: string;
  try {
    if (/\.xlsx$/i.test(file.name)) csv = (await spreadsheetToCsv(await file.arrayBuffer())).csv;
    else if (/\.csv$/i.test(file.name)) csv = (await file.text()).replace(/^﻿/, "");
    else return refuse("Choose an Excel (.xlsx) or CSV file.");
  } catch {
    return refuse("This file could not be read.");
  }
  const table = parseCsv(csv);
  if (table.length < 2) return refuse("The file needs a heading row and at least one person.");
  if (table.length - 1 > MAX_PEOPLE) return refuse(`Import at most ${MAX_PEOPLE} people at a time.`);
  return { ok: true, csv, fileName: file.name, header: table[0]!, sample: table[1]!, mapping: guessPeopleMapping(table[0]!), lines: table.length - 1 };
}

export type ImportRequest = { csv: string; mapping: (PeopleColumn | null)[]; options: ImportOptions };

function clean(input: ImportRequest): ImportRequest | null {
  if (typeof input?.csv !== "string" || input.csv.length > 8_000_000 || !Array.isArray(input.mapping) || !Array.isArray(input.options?.requirementKeys)) return null;
  const columns = new Set<unknown>(PEOPLE_COLUMNS.map((c) => c.key));
  return {
    csv: input.csv,
    mapping: input.mapping.map((m) => (columns.has(m) ? m : null)),
    options: {
      standing: parseStanding(input.options.standing) ?? "",
      requirementKeys: REQUIREMENT_CATALOGUE.onboarding.map((r) => r.key).filter((k) => input.options.requirementKeys.includes(k)),
    },
  };
}

export async function checkPeopleFile(input: ImportRequest): Promise<{ ok: true; rows: CheckedPerson[]; ready: number } | Refusal> {
  const who = await importer();
  if (!who.ok) return who;
  const request = clean(input);
  if (!request) return refuse("The file could not be read. Choose it again.");
  const { problem, rows, ready } = await checkPeopleImport(who.organizationId, request.csv, request.mapping, request.options);
  return problem ? refuse(problem) : { ok: true, rows, ready };
}

export async function sendPeopleFile(input: ImportRequest & { fileName: string; expected: number }): Promise<{ ok: true; message: string } | Refusal> {
  const who = await importer();
  if (!who.ok) return who;
  const request = clean(input);
  if (!request) return refuse("The file could not be read. Choose it again.");
  const sent = await submitPeopleImport({
    ...request,
    organizationId: who.organizationId,
    userId: who.userId,
    fileName: String(input.fileName ?? ""),
    expected: Number(input.expected),
    audit: await getAuditRequestMetadata(),
  });
  if (!sent.ok) return sent;
  const people = `${sent.count} ${sent.count === 1 ? "person" : "people"}`;
  const approvers = await findUsersWithPermission(who.organizationId, "people.manage");
  await notifyWithPreferences({
    type: "profile_changes",
    userIds: approvers.map((u) => u.id).filter((id) => id !== who.userId),
    title: "People imported, to review",
    message: `${people} from "${String(input.fileName)}" need a second person to approve them.`,
    actionUrl: "/people/drafts",
    relatedType: "RecordDraft",
    relatedId: sent.firstDraftId,
  }).catch((error) => console.error("[import] notify failed:", error));
  revalidatePath("/people/drafts");
  return { ok: true, message: `${people} sent for review.` };
}
