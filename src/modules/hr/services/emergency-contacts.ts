import type { Prisma } from "@/generated/prisma/client";
import {
  primaryEmergencyColumns,
  type EmergencyContact,
} from "@/src/modules/hr/lib/emergency-contacts";

/** Saved order, primary first. */
export const EMERGENCY_CONTACTS_SELECT = {
  orderBy: { position: "asc" },
  select: { name: true, relationship: true, phone: true },
} as const satisfies Prisma.Employee$emergencyContactsArgs;

/**
 * Replace an employee's emergency contacts with `contacts` (in order) and
 * mirror the first onto the employee columns. Run inside the caller's
 * transaction.
 */
export async function replaceEmergencyContacts(
  tx: Prisma.TransactionClient,
  employeeId: string,
  contacts: ReadonlyArray<EmergencyContact>,
): Promise<void> {
  await tx.employeeEmergencyContact.deleteMany({ where: { employeeId } });
  if (contacts.length > 0) {
    await tx.employeeEmergencyContact.createMany({
      data: contacts.map((contact, position) => ({
        employeeId,
        position,
        name: contact.name,
        relationship: contact.relationship,
        phone: contact.phone,
      })),
    });
  }
  await tx.employee.update({
    where: { id: employeeId },
    data: primaryEmergencyColumns(contacts),
  });
}
