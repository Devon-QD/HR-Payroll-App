import { describe, expect, it } from "vitest";

import { readDeleteReason } from "@/src/modules/hr/lib/employee-file-delete";

describe("employee file delete reason", () => {
  it("accepts expired and uploaded in error, with an optional note", () => {
    expect(readDeleteReason("EXPIRED", "")).toEqual({ ok: true, label: "Expired" });
    expect(readDeleteReason("ERROR", "wrong person")).toEqual({
      ok: true,
      label: "Uploaded in error: wrong person",
    });
  });

  it("needs a reason, and words for Other", () => {
    expect(readDeleteReason("", "").ok).toBe(false);
    expect(readDeleteReason("OTHER", " ").ok).toBe(false);
    expect(readDeleteReason("OTHER", "duplicate")).toEqual({ ok: true, label: "Other: duplicate" });
  });
});
