import { describe, expect, it } from "vitest";

import {
  employeeFileInlineHref,
  employeeFilePreviewKind,
} from "@/src/modules/hr/lib/employee-file-preview";

describe("employeeFileInlineHref", () => {
  it("adds an inline query flag for modal preview", () => {
    expect(employeeFileInlineHref("/people/employees/1/qualifications/2/file")).toBe(
      "/people/employees/1/qualifications/2/file?inline=1",
    );
  });
});

describe("employeeFilePreviewKind", () => {
  it("classifies previewable attachments", () => {
    expect(employeeFilePreviewKind("image/png")).toBe("image");
    expect(employeeFilePreviewKind("application/pdf")).toBe("pdf");
    expect(employeeFilePreviewKind(null)).toBe("unknown");
    expect(
      employeeFilePreviewKind(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ).toBe("unsupported");
  });
});
