import { describe, expect, it } from "vitest";

import {
  defaultJobDescriptionSelection,
  groupAttachableJobDescriptions,
  isManualJobDescriptionSelection,
  jobTitlesMatch,
  MANUAL_JOB_DESCRIPTION_VALUE,
  normalizeJobTitle,
  resolveSubmittedJobDescriptionId,
} from "@/src/modules/hr/lib/contract-job-description";

const catalog = [
  { id: "jd-ict", positionId: "pos-ict" },
  { id: "jd-fa", positionId: "pos-fa" },
];

describe("groupAttachableJobDescriptions", () => {
  it("keeps job descriptions for the selected position first", () => {
    expect(groupAttachableJobDescriptions(catalog, "pos-fa")).toEqual({
      forPosition: [{ id: "jd-fa", positionId: "pos-fa" }],
      other: [{ id: "jd-ict", positionId: "pos-ict" }],
    });
  });

  it("treats every catalog item as other when no position is selected", () => {
    expect(groupAttachableJobDescriptions(catalog, "")).toEqual({
      forPosition: [],
      other: catalog,
    });
  });
});

describe("defaultJobDescriptionSelection", () => {
  it("prefers the current attachment when it is still in the catalog", () => {
    expect(
      defaultJobDescriptionSelection(catalog, "pos-fa", "jd-ict"),
    ).toBe("jd-ict");
  });

  it("picks the job description for the selected position", () => {
    expect(defaultJobDescriptionSelection(catalog, "pos-fa")).toBe("jd-fa");
  });

  it("prefers a complete catalog document over a title-only stub", () => {
    expect(
      defaultJobDescriptionSelection(
        [
          {
            id: "stub",
            positionId: "pos-hr",
            title: "Senior Human Resource Officer",
            hasBody: false,
          },
          {
            id: "complete",
            positionId: "pos-other",
            title: "Senior Human Resources Officer",
            hasBody: true,
          },
        ],
        "pos-hr",
        "stub",
      ),
    ).toBe("complete");
  });

  it("falls back to a manual title when the position has no catalog item", () => {
    expect(defaultJobDescriptionSelection(catalog, "pos-new")).toBe(
      MANUAL_JOB_DESCRIPTION_VALUE,
    );
  });
});

describe("job description form values", () => {
  it("treats the manual sentinel as an empty catalog id", () => {
    expect(isManualJobDescriptionSelection(MANUAL_JOB_DESCRIPTION_VALUE)).toBe(
      true,
    );
    expect(resolveSubmittedJobDescriptionId(MANUAL_JOB_DESCRIPTION_VALUE)).toBeNull();
    expect(resolveSubmittedJobDescriptionId("jd-fa")).toBe("jd-fa");
  });

  it("normalizes typed job titles", () => {
    expect(normalizeJobTitle("  Manager  ")).toBe("Manager");
    expect(normalizeJobTitle("A")).toBeNull();
    expect(jobTitlesMatch("ICT Officer", "ict officer")).toBe(true);
  });
});
