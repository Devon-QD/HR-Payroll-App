import { describe, expect, it } from "vitest";

import {
  buildBulkUploadSlots,
  bulkUploadFieldName,
  parseBulkUploadItemType,
  planBulkUploadFromFormData,
} from "@/src/modules/hr/lib/employee-file-bulk-upload";

describe("buildBulkUploadSlots", () => {
  it("maps pack slots to uploadable fields in pack order", () => {
    const slots = buildBulkUploadSlots([
      {
        itemType: "ASSUMPTION_OF_DUTY",
        required: true,
        sortOrder: 30,
      },
      {
        itemType: "COPY_OF_ID",
        required: true,
        sortOrder: 10,
        label: "National ID",
      },
      {
        itemType: "BIRTH_CERTIFICATE",
        required: false,
        sortOrder: 20,
      },
    ]);

    expect(slots.map((slot) => slot.itemType)).toEqual([
      "COPY_OF_ID",
      "BIRTH_CERTIFICATE",
      "ASSUMPTION_OF_DUTY",
    ]);
    expect(slots[0]).toMatchObject({
      label: "National ID",
      fieldName: "file:COPY_OF_ID",
      required: true,
    });
    expect(slots[1]?.required).toBe(false);
  });
});

describe("planBulkUploadFromFormData", () => {
  it("plans the happy-path mapping of files onto checklist slots", () => {
    const formData = new FormData();
    formData.set("employeeId", "emp-1");
    formData.set(
      bulkUploadFieldName("COPY_OF_ID"),
      new File(["id-bytes"], "passport.pdf", { type: "application/pdf" }),
    );
    formData.set(
      bulkUploadFieldName("BIRTH_CERTIFICATE"),
      new File(["birth-bytes"], "birth.pdf", { type: "application/pdf" }),
    );
    // Empty / skipped slot
    formData.set(
      bulkUploadFieldName("MARRIAGE_CERTIFICATE"),
      new File([], "", { type: "application/pdf" }),
    );
    // Not in allowed set
    formData.set(
      bulkUploadFieldName("ASSUMPTION_OF_DUTY"),
      new File(["aod"], "aod.pdf", { type: "application/pdf" }),
    );

    const plan = planBulkUploadFromFormData(formData, [
      "COPY_OF_ID",
      "BIRTH_CERTIFICATE",
      "MARRIAGE_CERTIFICATE",
    ]);

    expect(plan).toEqual([
      { itemType: "COPY_OF_ID", fileName: "passport.pdf" },
      { itemType: "BIRTH_CERTIFICATE", fileName: "birth.pdf" },
    ]);
  });

  it("parses file field names", () => {
    expect(parseBulkUploadItemType("file:COPY_OF_ID")).toBe("COPY_OF_ID");
    expect(parseBulkUploadItemType("attachment")).toBeNull();
  });
});
