import { describe, expect, it } from "vitest";

import {
  draftReviewBlocker,
  draftTitle,
  formDataToPayload,
  payloadToFormData,
} from "@/src/modules/admin/lib/record-drafts";

describe("record drafts", () => {
  it("round-trips a form, keeping repeated fields and dropping framework ones", () => {
    const payload = formDataToPayload([
      ["firstName", "Ana"],
      ["lastName", "Ramdass"],
      ["tags", "a"],
      ["tags", "b"],
      ["$ACTION_ID_123", ""],
      ["draftId", "d1"],
    ]);
    expect(payload).toEqual({ firstName: "Ana", lastName: "Ramdass", tags: ["a", "b"] });
    const formData = payloadToFormData(payload);
    expect(formData.getAll("tags")).toEqual(["a", "b"]);
    expect(formData.get("firstName")).toBe("Ana");
  });

  it("titles a bulk-receive batch by count", () => {
    expect(
      draftTitle("ASSET", { bulkReceive: "1", manufacturer: "Dell", modelName: "OptiPlex", serialNumbers: "A1\n\nA2\r\nA3\n" }),
    ).toBe("3 × Dell OptiPlex (bulk receive)");
  });

  it("titles drafts by person or asset", () => {
    expect(draftTitle("EMPLOYEE", { firstName: "Ana", lastName: "Ramdass" })).toBe("Ana Ramdass");
    expect(draftTitle("ASSET", { manufacturer: "Dell", modelName: "Latitude 5440" })).toBe("Dell Latitude 5440");
    expect(draftTitle("ASSET", {})).toBe("New asset");
  });

  it("needs a different person on the same team to approve", () => {
    const draft = { kind: "EMPLOYEE" as const, status: "SUBMITTED", createdByUserId: "u1" };
    const hr = (code: string) => code === "people.manage";
    expect(draftReviewBlocker(draft, { userId: "u2", can: hr })).toBeNull();
    expect(draftReviewBlocker(draft, { userId: "u1", can: hr })).toMatch(/other than/);
    expect(draftReviewBlocker(draft, { userId: "u2", can: () => false })).toMatch(/Only HR/);
    // A new install: nobody else can approve a person yet. Assets always wait for a second person.
    expect(draftReviewBlocker(draft, { userId: "u1", can: hr, onlyApprover: true })).toBeNull();
    expect(draftReviewBlocker(draft, { userId: "u1", can: () => false, onlyApprover: true })).toMatch(/Only HR/);
    expect(draftReviewBlocker({ ...draft, kind: "ASSET" }, { userId: "u1", can: () => true, onlyApprover: true })).toMatch(/other than/);
    expect(draftReviewBlocker({ ...draft, kind: "ASSET" }, { userId: "u2", can: hr })).toMatch(/manage this register/);
    expect(draftReviewBlocker({ ...draft, status: "APPROVED" }, { userId: "u2", can: hr })).toMatch(/isn't waiting/);
  });
});
