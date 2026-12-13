import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { draftValue, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { isSamePerson, type PersonIdentity } from "@/src/modules/hr/lib/person-duplicates";

type Client = Prisma.TransactionClient | typeof prisma;

export type PersonOnFile = { id: string; employeeNumber: string; name: string; identity: PersonIdentity };

export function draftIdentity(payload: DraftPayload): PersonIdentity {
  const read = (key: string) => draftValue(payload, key);
  return {
    firstName: read("firstName"),
    middleName: read("middleName"),
    lastName: read("lastName"),
    personalEmail: read("personalEmail"),
    nisNumber: read("nisNumber"),
    birNumber: read("birNumber"),
    idType: read("idType"),
    idNumber: read("idNumber"),
    dateOfBirth: read("dateOfBirth"),
    hireDate: read("hireDate"),
    workforceCategory: read("workforceCategory"),
  };
}

const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

const LEFT = ["TERMINATED", "RETIRED", "INACTIVE"] as const;

/** People who work here now, or with `left` the ones who used to. */
export async function getPeopleOnFile(organizationId: string, client: Client = prisma, left = false): Promise<PersonOnFile[]> {
  // board-allowed: duplicate check covers Board payees entered as new people
  const people = await client.employee.findMany({
    where: {
      organizationId,
      deletedAt: null,
      ...(left ? { employmentStatus: { in: [...LEFT] } } : { isArchived: false, employmentStatus: { notIn: [...LEFT] } }),
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      middleName: true,
      lastName: true,
      personalEmail: true,
      nisNumber: true,
      birNumber: true,
      idType: true,
      idNumber: true,
      dateOfBirth: true,
      hireDate: true,
      workforceCategory: true,
    },
  });
  return people.map(({ id, employeeNumber, ...person }) => ({
    id,
    employeeNumber,
    name: `${person.firstName} ${person.lastName}`.trim(),
    identity: { ...person, dateOfBirth: day(person.dateOfBirth), hireDate: day(person.hireDate) },
  }));
}

export async function findPersonOnFile(
  organizationId: string,
  payload: DraftPayload,
  client: Client = prisma,
): Promise<PersonOnFile | null> {
  const identity = draftIdentity(payload);
  return (await getPeopleOnFile(organizationId, client)).find((person) => isSamePerson(identity, person.identity)) ?? null;
}

/** Someone who worked here before: they come back on their old record, not a second one. */
export async function findLeaverOnFile(
  organizationId: string,
  payload: DraftPayload,
  client: Client = prisma,
): Promise<PersonOnFile | null> {
  if (draftValue(payload, "registrationMethod") === "RETURNING") return null;
  const identity = draftIdentity(payload);
  return (await getPeopleOnFile(organizationId, client, true)).find((person) => isSamePerson(identity, person.identity)) ?? null;
}

/** Other entries for the same person that are still waiting or returned. */
export async function findOpenPersonDrafts(
  organizationId: string,
  payload: DraftPayload,
  excludeDraftId: string | null,
  client: Client = prisma,
) {
  const drafts = await client.recordDraft.findMany({
    where: {
      organizationId,
      kind: "EMPLOYEE",
      status: { in: ["SUBMITTED", "RETURNED"] },
      ...(excludeDraftId ? { id: { not: excludeDraftId } } : {}),
    },
    select: { id: true, title: true, status: true, createdByUserId: true, payload: true },
  });
  const identity = draftIdentity(payload);
  const returning = draftValue(payload, "returningEmployeeId");
  return drafts.filter((draft) => {
    const other = draft.payload as DraftPayload;
    return (returning !== "" && returning === draftValue(other, "returningEmployeeId")) || isSamePerson(identity, draftIdentity(other));
  });
}
