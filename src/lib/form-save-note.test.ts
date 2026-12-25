import { describe, expect, it } from "vitest";

import { formSaveNote } from "@/src/lib/form-save-note";

describe("formSaveNote", () => {
  it("names a refused save before anything else", () => {
    expect(formSaveNote("error", true).tone).toBe("destructive");
    expect(formSaveNote("error", false).tone).toBe("destructive");
  });
  it("says when changes are not saved, also after an earlier save", () => {
    expect(formSaveNote("idle", true).text).toBe("You have unsaved changes");
    expect(formSaveNote("success", true).text).toBe("You have unsaved changes");
  });
  it("is quiet otherwise", () => {
    expect(formSaveNote("success", false).text).toBe("Saved");
    expect(formSaveNote(undefined, false).text).toBe("No changes yet");
  });
});
