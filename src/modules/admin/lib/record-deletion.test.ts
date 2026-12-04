import { describe, expect, it } from "vitest";

import { parseRecordDeletion } from "@/src/modules/admin/lib/record-deletion";

describe("Deleting records switch", () => {
  it("is on unless explicitly switched off", () => {
    expect(parseRecordDeletion(undefined)).toEqual({ enabled: true });
    expect(parseRecordDeletion(null)).toEqual({ enabled: true });
    expect(parseRecordDeletion({})).toEqual({ enabled: true });
    expect(parseRecordDeletion({ enabled: true })).toEqual({ enabled: true });
    expect(parseRecordDeletion({ enabled: "false" })).toEqual({ enabled: true });
    expect(parseRecordDeletion({ enabled: false })).toEqual({ enabled: false });
  });
});
