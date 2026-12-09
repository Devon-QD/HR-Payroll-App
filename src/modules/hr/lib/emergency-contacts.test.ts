import { describe, expect, it } from "vitest";

import {
  describeEmergencyContacts,
  emergencyContactRowsFromForm,
  MAX_EMERGENCY_CONTACTS,
  primaryEmergencyColumns,
  resolveEmergencyContacts,
  sameEmergencyContacts,
  validateEmergencyContacts,
} from "./emergency-contacts";

function form(rows: Array<[string, string, string]>): FormData {
  const data = new FormData();
  for (const [name, relationship, phone] of rows) {
    data.append("emergencyContactName", name);
    data.append("emergencyContactRelationship", relationship);
    data.append("emergencyContactPhone", phone);
  }
  return data;
}

describe("emergency contacts", () => {
  it("reads repeated inputs row by row and drops blank rows", () => {
    const rows = emergencyContactRowsFromForm(
      form([
        [" Jane Doe ", "Mother", "868-555-0100"],
        ["", "", ""],
        ["Sam Doe", "", "+1 (868) 555 0101"],
      ]),
    );
    const result = validateEmergencyContacts(rows);
    expect(result).toEqual({
      ok: true,
      contacts: [
        { name: "Jane Doe", relationship: "Mother", phone: "868-555-0100" },
        { name: "Sam Doe", relationship: null, phone: "+1 (868) 555 0101" },
      ],
    });
  });

  it("allows no contacts at all", () => {
    expect(validateEmergencyContacts(emergencyContactRowsFromForm(form([["", "", ""]])))).toEqual({
      ok: true,
      contacts: [],
    });
  });

  it("flags the row that has neither name nor phone, by submitted index", () => {
    const result = validateEmergencyContacts([
      { name: "Jane", phone: null },
      { name: null, relationship: "Brother", phone: null },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors).toHaveProperty("emergencyContactName.1");
  });

  it("checks phone numbers", () => {
    const result = validateEmergencyContacts([{ name: "Jane", phone: "call me" }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors).toHaveProperty("emergencyContactPhone.0");
  });

  it("refuses more than the limit", () => {
    const rows = Array.from({ length: MAX_EMERGENCY_CONTACTS + 1 }, (_, i) => ({ name: `Person ${i}` }));
    expect(validateEmergencyContacts(rows).ok).toBe(false);
  });

  it("mirrors the first contact onto the employee columns", () => {
    expect(primaryEmergencyColumns([{ name: "A", relationship: "B", phone: "1234567" }, { name: "C", relationship: null, phone: null }])).toEqual({
      emergencyContactName: "A",
      emergencyContactRelationship: "B",
      emergencyContactPhone: "1234567",
    });
    expect(primaryEmergencyColumns([])).toEqual({
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
    });
  });

  it("falls back to the employee columns when no list is saved", () => {
    expect(
      resolveEmergencyContacts({
        contacts: [],
        emergencyContactName: "Old",
        emergencyContactRelationship: null,
        emergencyContactPhone: " ",
      }),
    ).toEqual([{ name: "Old", relationship: null, phone: null }]);
    expect(
      resolveEmergencyContacts({
        contacts: [{ name: "New", relationship: null, phone: null }],
        emergencyContactName: "Old",
        emergencyContactRelationship: null,
        emergencyContactPhone: null,
      }),
    ).toEqual([{ name: "New", relationship: null, phone: null }]);
  });

  it("compares and describes lists", () => {
    const a = [{ name: "A", relationship: "Mother", phone: "1234567" }];
    expect(sameEmergencyContacts(a, [{ ...a[0] }])).toBe(true);
    expect(sameEmergencyContacts(a, [])).toBe(false);
    expect(describeEmergencyContacts(a)).toBe("A (Mother) 1234567");
    expect(describeEmergencyContacts([])).toBeNull();
  });
});
