import { describe, expect, it } from "vitest";

import {
  matchEmployeeFilePack,
  packSlotsFromItems,
} from "@/src/modules/hr/lib/employee-file-pack-match";

describe("matchEmployeeFilePack", () => {
  const packs = [
    {
      id: "default",
      code: "DEFAULT",
      name: "Standard",
      workforceCategory: null,
      contractType: null,
      isDefault: true,
      items: [
        {
          itemType: "COPY_OF_ID" as const,
          required: true,
          sortOrder: 10,
          label: null,
        },
      ],
    },
    {
      id: "intern",
      code: "INTERN",
      name: "Internship pack",
      workforceCategory: "EMPLOYEE" as const,
      contractType: "INTERNSHIP" as const,
      isDefault: false,
      items: [
        {
          itemType: "COPY_OF_ID" as const,
          required: true,
          sortOrder: 10,
          label: null,
        },
        {
          itemType: "ASSUMPTION_OF_DUTY" as const,
          required: true,
          sortOrder: 20,
          label: null,
        },
      ],
    },
    {
      id: "contractor",
      code: "CONTRACTOR",
      name: "Contractor pack",
      workforceCategory: "CONTRACTOR" as const,
      contractType: null,
      isDefault: false,
      items: [
        {
          itemType: "COPY_OF_ID" as const,
          required: true,
          sortOrder: 10,
          label: null,
        },
      ],
    },
  ];

  it("prefers exact workforce + contract match", () => {
    const matched = matchEmployeeFilePack(packs, {
      workforceCategory: "EMPLOYEE",
      contractType: "INTERNSHIP",
    });
    expect(matched?.code).toBe("INTERN");
  });

  it("falls back to workforce-only then default", () => {
    expect(
      matchEmployeeFilePack(packs, {
        workforceCategory: "CONTRACTOR",
        contractType: "FIXED_TERM",
      })?.code,
    ).toBe("CONTRACTOR");

    // EMPLOYEE + PERMANENT has no exact pack; workforce-only hits INTERN.
    expect(
      matchEmployeeFilePack(packs, {
        workforceCategory: "EMPLOYEE",
        contractType: "PERMANENT",
      })?.code,
    ).toBe("INTERN");

    // No workforce/contract match → default.
    expect(
      matchEmployeeFilePack(packs, {
        workforceCategory: "BOARD",
        contractType: "PERMANENT",
      })?.code,
    ).toBe("DEFAULT");
  });
});

describe("packSlotsFromItems", () => {
  it("sorts by sortOrder for checklist / bulk upload", () => {
    const slots = packSlotsFromItems([
      {
        itemType: "ASSUMPTION_OF_DUTY",
        required: true,
        sortOrder: 50,
        label: null,
      },
      {
        itemType: "COPY_OF_ID",
        required: true,
        sortOrder: 10,
        label: "ID",
      },
    ]);

    expect(slots.map((slot) => slot.itemType)).toEqual([
      "COPY_OF_ID",
      "ASSUMPTION_OF_DUTY",
    ]);
    expect(slots[0]?.label).toBe("ID");
  });
});
