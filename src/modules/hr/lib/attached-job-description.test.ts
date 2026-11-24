import { describe, expect, it } from "vitest";

import {
  formatJobDescriptionOptionLabel,
  jobDescriptionHasDocumentBody,
  resolveAttachedJobDescription,
  resolveEmployeeJobDescriptionDocument,
  resolveLiveContractJobDescriptionDocument,
} from "@/src/modules/hr/lib/attached-job-description";

describe("resolveAttachedJobDescription", () => {
  it("prefers the contract attachment over assignment and position defaults", () => {
    expect(
      resolveAttachedJobDescription({
        contractJobDescription: "contract",
        assignmentJobDescription: "assignment",
        positionJobDescription: "position",
      }),
    ).toBe("contract");
  });

  it("falls back to the assignment then the position", () => {
    expect(
      resolveAttachedJobDescription({
        contractJobDescription: null,
        assignmentJobDescription: "assignment",
        positionJobDescription: "position",
      }),
    ).toBe("assignment");

    expect(
      resolveAttachedJobDescription({
        contractJobDescription: null,
        assignmentJobDescription: null,
        positionJobDescription: "position",
      }),
    ).toBe("position");
  });
});

describe("resolveEmployeeJobDescriptionDocument", () => {
  it("skips a title-only contract stub in favour of a complete catalog document", () => {
    expect(
      resolveEmployeeJobDescriptionDocument({
        contractJobDescription: { title: "Business Operation Assistant" },
        assignmentJobDescription: null,
        positionJobDescription: { title: "Business Operation Assistant" },
        catalogJobDescription: {
          title: "Business Operations Assistant I (BOA I)",
          summary: "Provides administrative support.",
        },
        hasBody: jobDescriptionHasDocumentBody,
      }),
    ).toEqual({
      title: "Business Operations Assistant I (BOA I)",
      summary: "Provides administrative support.",
    });
  });
});

describe("resolveLiveContractJobDescriptionDocument", () => {
  it("returns null when there is no live ACTIVE current contract", () => {
    expect(
      resolveLiveContractJobDescriptionDocument({
        hasLiveContract: false,
        contractJobDescription: null,
        catalogJobDescription: {
          title: "Senior ICT Officer",
          summary: "Leads ICT.",
        },
        hasBody: jobDescriptionHasDocumentBody,
      }),
    ).toBeNull();
  });

  it("returns null when a live contract has no contract or catalog document", () => {
    expect(
      resolveLiveContractJobDescriptionDocument({
        hasLiveContract: true,
        contractJobDescription: null,
        catalogJobDescription: null,
        hasBody: jobDescriptionHasDocumentBody,
      }),
    ).toBeNull();
  });

  it("uses the contract attachment when a live contract exists", () => {
    expect(
      resolveLiveContractJobDescriptionDocument({
        hasLiveContract: true,
        contractJobDescription: {
          title: "Manager Projects and Construction",
          summary: "Leads project delivery.",
        },
        catalogJobDescription: null,
        hasBody: jobDescriptionHasDocumentBody,
      }),
    ).toEqual({
      title: "Manager Projects and Construction",
      summary: "Leads project delivery.",
    });
  });
});

describe("jobDescriptionHasDocumentBody", () => {
  it("treats duties as enough body for a complete document", () => {
    expect(
      jobDescriptionHasDocumentBody({
        criteria: [{ title: "Maintain filing systems" }],
      }),
    ).toBe(true);
    expect(jobDescriptionHasDocumentBody({})).toBe(false);
  });
});

describe("formatJobDescriptionOptionLabel", () => {
  it("avoids repeating a title that already matches the position", () => {
    expect(
      formatJobDescriptionOptionLabel({
        title: "Manager",
        positionTitle: "Manager",
        departmentName: "Finance and Administration",
        versionNumber: 1,
      }),
    ).toBe("Manager · Finance and Administration · v1");
  });

  it("includes the position when the document title differs", () => {
    expect(
      formatJobDescriptionOptionLabel({
        title: "Manager, Finance and Administration",
        positionTitle: "Manager",
        departmentName: "Finance and Administration",
        versionNumber: 2,
      }),
    ).toBe(
      "Manager, Finance and Administration · Manager · Finance and Administration · v2",
    );
  });
});
