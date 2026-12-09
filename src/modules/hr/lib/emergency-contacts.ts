/**
 * Emergency contacts: several per employee, in the order to call them
 * (owner request, 9 Dec 2026). The first is the primary contact and is
 * mirrored onto the employee's `emergencyContact*` columns.
 *
 * Forms repeat the three inputs once per contact, keeping the original
 * names (`emergencyContactName`, `emergencyContactRelationship`,
 * `emergencyContactPhone`), so `FormData.getAll` returns them row by row.
 *
 * Client-safe and pure.
 */

export const MAX_EMERGENCY_CONTACTS = 5;

export type EmergencyContact = {
  name: string | null;
  relationship: string | null;
  phone: string | null;
};

export type EmergencyContactErrors = Record<string, string>;

const PHONE_PATTERN = /^[+()\d\s.-]{7,20}$/;
const MAX_LENGTH = 200;

function clean(value: FormDataEntryValue | string | null | undefined): string | null {
  const trimmed = (typeof value === "string" ? value : "").trim();
  return trimmed ? trimmed : null;
}

/** Field-error key for one input of one row, e.g. `emergencyContactPhone.1`. */
export function emergencyFieldKey(field: "name" | "relationship" | "phone", index: number): string {
  const base =
    field === "name" ? "emergencyContactName" : field === "relationship" ? "emergencyContactRelationship" : "emergencyContactPhone";
  return `${base}.${index}`;
}

/**
 * Contacts from raw rows: blanks trimmed, empty rows dropped, then checked.
 * Error keys use the row index as submitted, so the form can mark the input.
 */
export function validateEmergencyContacts(
  rows: ReadonlyArray<Partial<Record<keyof EmergencyContact, string | null | undefined>>>,
): { ok: true; contacts: EmergencyContact[] } | { ok: false; fieldErrors: EmergencyContactErrors; message: string } {
  const fieldErrors: EmergencyContactErrors = {};
  const contacts: EmergencyContact[] = [];

  rows.forEach((row, index) => {
    const contact: EmergencyContact = {
      name: clean(row.name),
      relationship: clean(row.relationship),
      phone: clean(row.phone),
    };
    if (!contact.name && !contact.relationship && !contact.phone) return;

    if (!contact.name && !contact.phone) {
      fieldErrors[emergencyFieldKey("name", index)] = "Add a name or a phone number for this contact.";
    }
    if (contact.phone && !PHONE_PATTERN.test(contact.phone)) {
      fieldErrors[emergencyFieldKey("phone", index)] = "Enter a phone number (digits, spaces, + or -).";
    }
    for (const field of ["name", "relationship", "phone"] as const) {
      if ((contact[field]?.length ?? 0) > MAX_LENGTH) {
        fieldErrors[emergencyFieldKey(field, index)] = "Keep this under 200 characters.";
      }
    }
    contacts.push(contact);
  });

  if (contacts.length > MAX_EMERGENCY_CONTACTS) {
    return {
      ok: false,
      fieldErrors,
      message: `Add up to ${MAX_EMERGENCY_CONTACTS} emergency contacts.`,
    };
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors, message: "Check the highlighted emergency contact." };
  }
  return { ok: true, contacts };
}

/** The repeated emergency-contact inputs of a form, row by row. */
export function emergencyContactRowsFromForm(
  formData: FormData,
): Array<Record<keyof EmergencyContact, string | null>> {
  const names = formData.getAll("emergencyContactName");
  const relationships = formData.getAll("emergencyContactRelationship");
  const phones = formData.getAll("emergencyContactPhone");
  const count = Math.max(names.length, relationships.length, phones.length);
  return Array.from({ length: count }, (_, index) => ({
    name: clean(names[index]),
    relationship: clean(relationships[index]),
    phone: clean(phones[index]),
  }));
}

/** The employee columns that mirror the primary (first) contact. */
export function primaryEmergencyColumns(contacts: ReadonlyArray<EmergencyContact>): {
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
} {
  const first = contacts[0];
  return {
    emergencyContactName: first?.name ?? null,
    emergencyContactRelationship: first?.relationship ?? null,
    emergencyContactPhone: first?.phone ?? null,
  };
}

/**
 * The contacts to show: the saved list, or (for a record saved before the
 * list existed and not migrated) the single contact on the employee columns.
 */
export function resolveEmergencyContacts(input: {
  contacts: ReadonlyArray<EmergencyContact> | null | undefined;
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
}): EmergencyContact[] {
  const saved = (input.contacts ?? []).filter((contact) => contact.name?.trim() || contact.phone?.trim());
  if (saved.length > 0) return saved.map((contact) => ({ ...contact }));
  const legacy: EmergencyContact = {
    name: clean(input.emergencyContactName),
    relationship: clean(input.emergencyContactRelationship),
    phone: clean(input.emergencyContactPhone),
  };
  return legacy.name || legacy.phone ? [legacy] : [];
}

export function sameEmergencyContacts(
  a: ReadonlyArray<EmergencyContact>,
  b: ReadonlyArray<EmergencyContact>,
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (contact, index) =>
        contact.name === b[index].name &&
        contact.relationship === b[index].relationship &&
        contact.phone === b[index].phone,
    )
  );
}

/** "Jane Doe (Mother) 868-555-0100; Sam Doe" — for audit entries. */
export function describeEmergencyContacts(contacts: ReadonlyArray<EmergencyContact>): string | null {
  if (contacts.length === 0) return null;
  return contacts
    .map((contact) =>
      [contact.name ?? "Not named", contact.relationship ? `(${contact.relationship})` : null, contact.phone]
        .filter(Boolean)
        .join(" "),
    )
    .join("; ");
}
