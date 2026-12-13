import "server-only";

import { prisma } from "@/lib/prisma";
import { draftValue, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { resolveEmergencyContacts } from "@/src/modules/hr/lib/emergency-contacts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { EMERGENCY_CONTACTS_SELECT } from "@/src/modules/hr/services/emergency-contacts";
import { returnBlocker } from "@/src/modules/hr/services/register-person";

const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? "";

/** People who worked here before, for HR to pick from. */
export async function listLeavers(organizationId: string) {
  const people = await prisma.employee.findMany({
    where: { organizationId, deletedAt: null, employmentStatus: { in: ["TERMINATED", "RETIRED", "INACTIVE"] }, AND: staffOnlyEmployeeWhere() },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, terminationDate: true },
  });
  return people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, number: p.employeeNumber, lastDay: day(p.terminationDate) || null }));
}

/** What is on file for someone coming back, under the form's field names. */
export async function getReturningPerson(organizationId: string, employeeId: string) {
  const person = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId, deletedAt: null, AND: staffOnlyEmployeeWhere() },
    include: { emergencyContacts: EMERGENCY_CONTACTS_SELECT, user: { select: { isActive: true } } },
  });
  if (!person) return null;
  return {
    id: person.id,
    number: person.employeeNumber,
    startDate: day(person.hireDate),
    lastDay: day(person.terminationDate),
    login: person.user ? (person.user.isActive ? ("OPEN" as const) : ("CLOSED" as const)) : null,
    blocker: await returnBlocker(prisma, organizationId, employeeId),
    contacts: resolveEmergencyContacts({ ...person, contacts: person.emergencyContacts }),
    fields: {
      firstName: person.firstName,
      middleName: person.middleName ?? "",
      lastName: person.lastName,
      preferredName: person.preferredName ?? "",
      workEmail: person.workEmail ?? "",
      personalEmail: person.personalEmail ?? "",
      phone: person.phone ?? "",
      address: person.address ?? "",
      dateOfBirth: day(person.dateOfBirth),
      nisNumber: person.nisNumber ?? "",
      birNumber: person.birNumber ?? "",
      idType: person.idType ?? "",
      idNumber: person.idNumber ?? "",
      workforceCategory: person.workforceCategory as string,
      employmentType: person.employmentType as string,
    },
  };
}
export type ReturningPerson = NonNullable<Awaited<ReturnType<typeof getReturningPerson>>>;

/**
 * Keeps only what differs from the record, so approving later can't put an old
 * value back over something corrected meanwhile.
 */
export async function prepareReturn(
  organizationId: string,
  payload: DraftPayload,
): Promise<{ ok: true; payload: DraftPayload } | { ok: false; message: string; fieldErrors?: Record<string, string> }> {
  const person = await getReturningPerson(organizationId, draftValue(payload, "returningEmployeeId"));
  if (!person) return { ok: false, message: "Choose who is coming back." };
  if (person.blocker) return { ok: false, message: person.blocker };
  const lastDay = person.lastDay || draftValue(payload, "lastDay");
  const problem = (field: string, message: string) => ({ ok: false as const, message, fieldErrors: { [field]: message } });
  if (!lastDay) return problem("lastDay", "Enter their last day. It is not on file.");
  if (!person.lastDay && lastDay < person.startDate) return problem("lastDay", "This can't be before their old start date.");
  if (draftValue(payload, "hireDate") <= lastDay) return problem("hireDate", "The new start date must be after their last day.");

  const next = { ...payload };
  if (person.lastDay) delete next.lastDay;
  const same = (key: keyof typeof person.fields) => draftValue(payload, key) === person.fields[key];
  for (const key of ["middleName", "preferredName", "workEmail", "personalEmail", "phone", "address", "dateOfBirth", "nisNumber", "birNumber"] as const) {
    if (same(key)) delete next[key];
  }
  if (same("idType") && same("idNumber")) {
    delete next.idType;
    delete next.idNumber;
  }
  const list = (key: string) => [payload[key] ?? []].flat().map((value) => value.trim());
  const entered = list("emergencyContactName").map((name, i) => [name, list("emergencyContactRelationship")[i] ?? "", list("emergencyContactPhone")[i] ?? ""]).filter((row) => row.some(Boolean));
  const onFile = person.contacts.map((c) => [c.name ?? "", c.relationship ?? "", c.phone ?? ""]);
  if (JSON.stringify(entered) === JSON.stringify(onFile)) {
    for (const key of ["emergencyContactName", "emergencyContactRelationship", "emergencyContactPhone"]) delete next[key];
  }
  return { ok: true, payload: next };
}
