import { describe, expect, it } from "vitest";

import {
  packChoiceFor,
  planPackChanges,
  readPackChoices,
} from "@/src/modules/hr/lib/employee-file-pack-choices";

const current = [
  { itemType: "COPY_OF_ID" as const, required: true },
  { itemType: "MARRIAGE_CERTIFICATE" as const, required: false },
];

describe("employee file pack choices", () => {
  it("reads the current choice of each slot", () => {
    expect(packChoiceFor("COPY_OF_ID", current)).toBe("required");
    expect(packChoiceFor("MARRIAGE_CERTIFICATE", current)).toBe("optional");
    expect(packChoiceFor("RESUME", current)).toBe("off");
  });

  it("only plans the slots that changed", () => {
    const form = new FormData();
    form.set("slot:COPY_OF_ID", "required");
    form.set("slot:MARRIAGE_CERTIFICATE", "off");
    form.set("slot:RESUME", "optional");
    form.set("slot:POLICE_CERTIFICATE", "required");
    const plan = planPackChanges(current, readPackChoices(form));
    expect(plan.remove).toEqual(["MARRIAGE_CERTIFICATE"]);
    expect(plan.add).toEqual([
      { itemType: "POLICE_CERTIFICATE", required: true, sortOrder: 35 },
      { itemType: "RESUME", required: false, sortOrder: 45 },
    ]);
    expect(plan.change).toEqual([]);
    expect(plan.summary).toHaveLength(3);
  });

  it("ignores the work permit and unknown values", () => {
    const form = new FormData();
    form.set("slot:WORK_PERMIT", "required");
    form.set("slot:COPY_OF_ID", "sometimes");
    expect(readPackChoices(form).size).toBe(0);
  });

  it("switches required to optional as a change", () => {
    const form = new FormData();
    form.set("slot:COPY_OF_ID", "optional");
    expect(planPackChanges(current, readPackChoices(form)).change).toEqual([
      { itemType: "COPY_OF_ID", required: false },
    ]);
  });
});
