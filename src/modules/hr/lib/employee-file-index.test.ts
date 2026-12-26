import { describe, expect, it } from "vitest";

import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type {
  CredentialListItem,
  QualificationDocumentListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import {
  buildEmployeeFileFacetHref,
  credentialMatchesFacet,
  letterMatchesFacet,
  parseEmployeeFileFacet,
  qualificationMatchesFacet,
  trainingMatchesFacet,
} from "@/src/modules/hr/lib/employee-file-index";

function letter(
  overrides: Partial<CorrespondenceListItem> = {},
): CorrespondenceListItem {
  return {
    id: "l1",
    category: "GENERAL",
    subType: null,
    title: "Letter",
    status: "ISSUED",
    employeeVisible: true,
    managerVisible: false,
    requiresAcknowledgement: true,
    allowsEmployeeResponse: false,
    effectiveDate: "2026-01-01",
    issueDate: "2026-01-01",
    retentionUntil: null,
    attachmentCount: 0,
    issuedByName: null,
    canAcknowledge: false,
    isAckOverdue: false,
    ...overrides,
  };
}

describe("parseEmployeeFileFacet", () => {
  it("defaults unknown values to all", () => {
    expect(parseEmployeeFileFacet(undefined)).toBe("all");
    expect(parseEmployeeFileFacet("nope")).toBe("all");
    expect(parseEmployeeFileFacet("expiring")).toBe("expiring");
  });
});

describe("employee file facet matchers", () => {
  it("routes letters vs records and confidential/needs-ack/expiring", () => {
    const confidential = letter({ employeeVisible: false });
    const needsAck = letter({ canAcknowledge: true });
    const overdue = letter({ isAckOverdue: true });
    const soon = new Date();
    soon.setUTCDate(soon.getUTCDate() + 14);
    const retention = letter({
      retentionUntil: soon.toISOString().slice(0, 10),
    });

    expect(letterMatchesFacet(confidential, "confidential")).toBe(true);
    expect(letterMatchesFacet(letter(), "confidential")).toBe(false);
    expect(letterMatchesFacet(needsAck, "needsAck")).toBe(true);
    expect(letterMatchesFacet(overdue, "needsAck")).toBe(true);
    expect(letterMatchesFacet(retention, "expiring")).toBe(true);
    expect(letterMatchesFacet(letter(), "records")).toBe(false);
    expect(letterMatchesFacet(letter(), "letters")).toBe(true);
  });

  it("flags incomplete and expiring credentials/training", () => {
    const credential = {
      id: "c1",
      name: "Licence",
      issuer: null,
      referenceNumber: null,
      addedByUserId: null,
      issueDate: null,
      expiryDate: "2026-12-01",
      employeeVisible: false,
      expiryStatus: "EXPIRING",
      standing: null,
      hasAttachment: false,
      downloadHref: null,
      mimeType: null,
      storedFileId: null,
      versions: [],
    } satisfies CredentialListItem;

    const training = {
      id: "t1",
      courseName: "Safety",
      provider: null,
      completedAt: "2024-01-01",
      expiryDate: null,
      employeeVisible: true,
      expiryStatus: "OK",
      standing: null,
      hasAttachment: true,
      downloadHref: null,
      mimeType: null,
      storedFileId: null,
      versions: [],
    } satisfies TrainingListItem;

    expect(credentialMatchesFacet(credential, "incomplete")).toBe(true);
    expect(credentialMatchesFacet(credential, "expiring")).toBe(true);
    expect(credentialMatchesFacet(credential, "confidential")).toBe(true);
    expect(credentialMatchesFacet(credential, "letters")).toBe(false);
    expect(trainingMatchesFacet(training, "records")).toBe(true);
    expect(trainingMatchesFacet(training, "expiring")).toBe(false);
  });

  it("treats missing qualification proof as incomplete", () => {
    const qualification = {
      id: "q1",
      title: "CXC",
      documentType: "CXC",
      qualificationSubtype: null,
      degreeType: null,
      customTypeLabel: null,
      programme: null,
      awardClass: null,
      inProgress: false,
      issuer: null,
      issueDate: null,
      year: null,
      employeeVisible: true,
      notes: null,
      hasAttachment: false,
      downloadHref: null,
      mimeType: null,
      storedFileId: null,
      versions: [],
      entries: [],
    } satisfies QualificationDocumentListItem;

    expect(qualificationMatchesFacet(qualification, "incomplete")).toBe(true);
    expect(qualificationMatchesFacet(qualification, "letters")).toBe(false);
    expect(qualificationMatchesFacet(qualification, "records")).toBe(true);
  });
});

describe("buildEmployeeFileFacetHref", () => {
  it("omits query for all and encodes other facets", () => {
    expect(buildEmployeeFileFacetHref("/people/employees/e1/documents", "all")).toBe(
      "/people/employees/e1/documents",
    );
    expect(
      buildEmployeeFileFacetHref("/people/employees/e1/documents", "needsAck"),
    ).toBe("/people/employees/e1/documents?facet=needsAck");
  });
});
