import "server-only";

import { randomUUID } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { draftIdentity, getPeopleOnFile } from "@/src/modules/admin/data/find-person-duplicates";
import { draftTitle, draftValue, payloadToFormData, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { normalizeLoginEmail } from "@/src/modules/auth/lib/employee-login-email";
import { readPeopleFile, type PeopleColumn } from "@/src/modules/hr/lib/people-import";
import { isSamePerson } from "@/src/modules/hr/lib/person-duplicates";
import { parseStanding, registrationProblems } from "@/src/modules/hr/lib/registration";
import { validateEmployee } from "@/src/modules/hr/services/employee-form-values";

export type ImportOptions = { standing: string; requirementKeys: string[] };
export type CheckedPerson = { line: number; name: string; detail: string; problems: string[] };
type Ready = { line: number; payload: DraftPayload };
type Client = Prisma.TransactionClient | typeof prisma;

const key = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

/** Checks every line against the same rules as entering one person. */
async function check(client: Client, organizationId: string, csv: string, mapping: (PeopleColumn | null)[] | null, options: ImportOptions) {
  const file = readPeopleFile(csv, mapping);
  if (file.problem) return { problem: file.problem, rows: [] as CheckedPerson[], ready: [] as Ready[] };
  const emails = file.people.map((p) => draftValue(p.payload, "personalEmail")).filter(Boolean).map(normalizeLoginEmail);
  const [departments, here, left, waiting, numbers, logins] = await Promise.all([
    client.department.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true, positions: { where: { isActive: true }, select: { id: true, title: true } } } }),
    getPeopleOnFile(organizationId, client),
    getPeopleOnFile(organizationId, client, true),
    client.recordDraft.findMany({ where: { organizationId, kind: "EMPLOYEE", status: { in: ["SUBMITTED", "RETURNED"] } }, select: { payload: true } }),
    // board-allowed: an employee number is unique across everyone on file.
    client.employee.findMany({ where: { organizationId }, select: { employeeNumber: true } }),
    client.user.findMany({ where: { email: { in: emails } }, select: { email: true } }),
  ]);
  const taken = new Set([...numbers.map((n) => key(n.employeeNumber)), ...waiting.map((w) => key(draftValue(w.payload as DraftPayload, "existingNumber")))]);
  const usedEmails = new Set(logins.map((l) => key(l.email)));
  const entries = waiting.map((w) => draftIdentity(w.payload as DraftPayload));
  const earlier: { line: number; identity: ReturnType<typeof draftIdentity>; number: string }[] = [];
  const today = todayIsoDate();
  const rows: CheckedPerson[] = [];
  const ready: Ready[] = [];

  for (const person of file.people) {
    const problems = [...person.problems];
    const payload: DraftPayload = { ...person.payload };
    if (options.requirementKeys.length) payload.requirementKeys = options.requirementKeys;
    const standing = parseStanding(options.standing);
    if (standing) payload.standing = standing;

    if (person.department) {
      const found = departments.filter((d) => key(d.name) === key(person.department));
      if (found.length !== 1) problems.push(found.length ? `More than one department is called "${person.department}".` : `There is no department called "${person.department}".`);
      else {
        payload.departmentId = found[0]!.id;
        if (person.position) {
          const seats = found[0]!.positions.filter((p) => key(p.title) === key(person.position));
          if (seats.length !== 1) problems.push(seats.length ? `${found[0]!.name} has more than one position called "${person.position}".` : `${found[0]!.name} has no position called "${person.position}".`);
          else payload.positionId = seats[0]!.id;
        }
      }
    } else if (person.position) problems.push("A position needs a department.");
    if (draftValue(payload, "workforceCategory") !== "EMPLOYEE" && person.department) problems.push("Only employees have a department here. Leave it blank for agents and contractors.");

    if (person.problems.length === 0) {
      problems.push(...Object.values({ ...validateEmployee(payloadToFormData(payload)).fieldErrors, ...registrationProblems(payload, today) }));
    }
    const identity = draftIdentity(payload);
    const match = here.find((p) => isSamePerson(identity, p.identity));
    const leaver = match ? undefined : left.find((p) => isSamePerson(identity, p.identity));
    const twin = earlier.find((e) => isSamePerson(identity, e.identity));
    if (match) problems.push(`Already on file as ${match.employeeNumber}.`);
    if (leaver) problems.push(`Worked here before as ${leaver.employeeNumber}. Add them on their own as someone coming back.`);
    if (twin) problems.push(`The same person as line ${twin.line}.`);
    if (entries.some((e) => isSamePerson(identity, e))) problems.push("Already entered and waiting for review.");
    const number = key(draftValue(payload, "existingNumber"));
    if (number && !match && taken.has(number)) problems.push(`Employee number ${draftValue(payload, "existingNumber")} is already in use.`);
    if (number && earlier.some((e) => e.number === number)) problems.push(`Employee number ${draftValue(payload, "existingNumber")} is on another line too.`);
    const email = draftValue(payload, "personalEmail");
    if (email && !match && !leaver && usedEmails.has(key(normalizeLoginEmail(email)))) problems.push("That personal email already belongs to another sign-in.");
    earlier.push({ line: person.line, identity, number });

    rows.push({ line: person.line, name: person.name, detail: [person.position, person.department].filter(Boolean).join(" · "), problems: [...new Set(problems)] });
    if (problems.length === 0) ready.push({ line: person.line, payload });
  }
  return { problem: null, rows, ready };
}

export async function checkPeopleImport(organizationId: string, csv: string, mapping: (PeopleColumn | null)[] | null, options: ImportOptions) {
  const { problem, rows, ready } = await check(prisma, organizationId, csv, mapping, options);
  return { problem, rows, ready: ready.length };
}

/**
 * Sends the lines with no problem for review, as one batch. Checked again
 * under the same lock as entering one person, so nobody is entered twice.
 */
export async function submitPeopleImport(input: {
  organizationId: string;
  userId: string;
  csv: string;
  mapping: (PeopleColumn | null)[] | null;
  options: ImportOptions;
  fileName: string;
  /** How many the person was told would be sent. */
  expected: number;
  audit: AuditRequestMetadata;
}): Promise<{ ok: true; batchId: string; count: number; firstDraftId: string } | { ok: false; message: string }> {
  const { organizationId, userId } = input;
  return prisma.$transaction(
    async (tx) => {
      await lockAdvisoryXact(tx, "person-draft", organizationId);
      const { problem, ready } = await check(tx, organizationId, input.csv, input.mapping, input.options);
      if (problem) return { ok: false as const, message: problem };
      if (ready.length === 0) return { ok: false as const, message: "No line is ready to send." };
      if (ready.length !== input.expected) return { ok: false as const, message: "Something changed since the file was checked. Check it again." };
      const batchId = randomUUID();
      const batchName = input.fileName.trim().slice(0, 120) || "Import";
      const at = Date.now();
      await tx.recordDraft.createMany({
        data: ready.map(({ payload }, i) => ({
          organizationId,
          kind: "EMPLOYEE" as const,
          title: draftTitle("EMPLOYEE", payload),
          payload: payload as Prisma.InputJsonValue,
          createdByUserId: userId,
          batchId,
          batchName,
          // Keeps the order of the file.
          createdAt: new Date(at + i),
        })),
      });
      const first = await tx.recordDraft.findFirstOrThrow({ where: { batchId }, orderBy: { createdAt: "asc" }, select: { id: true } });
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "hr",
        action: "IMPORT_DRAFTS",
        entityType: "RecordDraft",
        entityId: first.id,
        description: `Sent ${ready.length} people from "${batchName}" for review.`,
        newValues: { batchId, count: ready.length, standing: input.options.standing || null, requirements: input.options.requirementKeys },
        ...input.audit,
      });
      return { ok: true as const, batchId, count: ready.length, firstDraftId: first.id };
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}
