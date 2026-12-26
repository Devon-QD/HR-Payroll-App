import { describe, expect, it } from "vitest";

import type {
  CredentialListItem,
  QualificationDocumentListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import {
  buildEmployeeFileCv,
  cvSummaryLine,
  monthYear,
  type CvChecklistItem,
  type CvInput,
} from "@/src/modules/hr/lib/employee-file-cv";
import { checklistItemLabel, resolveEmployeeFileChecklist } from "@/src/modules/hr/lib/employee-file-checklist";

function qualification(
  id: string,
  overrides: Partial<QualificationDocumentListItem>,
): QualificationDocumentListItem {
  return {
    id,
    title: id,
    documentType: "OTHER",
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
    hasAttachment: true,
    downloadHref: `/q/${id}`,
    mimeType: "application/pdf",
    storedFileId: null,
    versions: [],
    entries: [],
    ...overrides,
  };
}

function credential(id: string, overrides: Partial<CredentialListItem> = {}): CredentialListItem {
  return {
    id,
    name: id,
    issuer: null,
    referenceNumber: null,
    addedByUserId: null,
    issueDate: null,
    expiryDate: null,
    employeeVisible: true,
    expiryStatus: "OK",
    standing: null,
    hasAttachment: true,
    downloadHref: `/c/${id}`,
    mimeType: null,
    storedFileId: null,
    versions: [],
    ...overrides,
  };
}

function slot(overrides: Partial<CvChecklistItem> & Pick<CvChecklistItem, "itemType">): CvChecklistItem {
  return {
    label: checklistItemLabel(overrides.itemType),
    status: "MISSING",
    required: true,
    allowsNotApplicable: false,
    notApplicable: false,
    employeeVisible: true,
    sourceKind: null,
    linkedLabel: null,
    linkedHref: null,
    credentialId: null,
    qualificationDocumentId: null,
    checklistItemId: null,
    downloadHref: null,
    details: null,
    versions: [],
    ...overrides,
  };
}

function input(overrides: Partial<CvInput>): CvInput {
  return {
    employeeId: "e1",
    canManage: true,
    facet: "all",
    idType: null,
    career: [],
    qualifications: [],
    credentials: [],
    trainingRecords: [],
    checklist: [],
    letters: [],
    letterHref: (id) => `/l/${id}`,
    formatDate: (iso) => iso,
    ...overrides,
  };
}

describe("employee file as a CV", () => {
  it("lists education highest first", () => {
    const sections = buildEmployeeFileCv(
      input({
        qualifications: [
          qualification("csec", { documentType: "CXC", qualificationSubtype: "CSEC", year: 2010 }),
          qualification("bsc", { documentType: "UNIVERSITY", degreeType: "BSC", year: 2016 }),
          qualification("phd", { documentType: "UNIVERSITY", degreeType: "PHD", year: 2022 }),
          qualification("msc", { documentType: "UNIVERSITY", degreeType: "MSC", year: 2019 }),
        ],
      }),
    );
    const education = sections.find((section) => section.key === "education")!;
    expect(education.rows.map((row) => row.key)).toEqual([
      "qualification:phd",
      "qualification:msc",
      "qualification:bsc",
      "qualification:csec",
    ]);
    expect(education.rows[0]!.when).toBe("2022");
  });

  it("marks replaced and not-needed documents, and asks for no copy of them", () => {
    const rows = buildEmployeeFileCv(
      input({
        credentials: [
          credential("new"),
          credential("old", { standing: "replaced", hasAttachment: false }),
          credential("gone", { standing: "not-needed", hasAttachment: false }),
          credential("bare", { hasAttachment: false }),
        ],
      }),
    ).flatMap((section) => section.rows);
    const tags = (id: string) => rows.find((row) => row.key === `credential:${id}`)!.tags.map((tag) => tag.label);
    expect([tags("new"), tags("old"), tags("gone"), tags("bare")]).toEqual([[], ["Replaced"], ["Not needed"], ["No copy on file"]]);
  });

  it("shows studying awards with their expected year and award class", () => {
    const [row] = buildEmployeeFileCv(
      input({
        qualifications: [
          qualification("mba", {
            title: "MBA",
            programme: "Finance",
            awardClass: "Distinction",
            inProgress: true,
            year: 2027,
          }),
        ],
      }),
    ).find((section) => section.key === "education")!.rows;
    expect(row!.title).toBe("MBA in Finance");
    expect(row!.when).toBe("Expected 2027");
    expect(row!.lines[0]).toContain("Distinction");
    expect(row!.tags.map((tag) => tag.label)).toContain("Studying");
  });

  it("keeps personal documents apart and does not repeat them as credentials", () => {
    const sections = buildEmployeeFileCv(
      input({
        idType: "NATIONAL_ID",
        credentials: [credential("id-copy"), credential("shrm", { issueDate: "2024-03-01" })],
        checklist: [
          slot({
            itemType: "COPY_OF_ID",
            status: "UPLOADED",
            sourceKind: "credential",
            credentialId: "id-copy",
            downloadHref: "/c/id-copy",
            details: { referenceNumber: null, issueDate: null, expiryDate: "2027-01-01", expiryStatus: "EXPIRING" },
          }),
          slot({ itemType: "BIRTH_CERTIFICATE" }),
          slot({ itemType: "MARRIAGE_CERTIFICATE", required: false, allowsNotApplicable: true }),
          slot({ itemType: "ASSUMPTION_OF_DUTY", allowsNotApplicable: true }),
        ],
      }),
    );
    const keys = sections.map((section) => section.key);
    expect(keys).toEqual(["education", "credentials", "personal", "employment"]);
    expect(sections.find((s) => s.key === "credentials")!.rows.map((r) => r.key)).toEqual([
      "credential:shrm",
    ]);
    const personal = sections.find((s) => s.key === "personal")!.rows;
    expect(personal.map((r) => r.title)).toEqual([
      "Identification",
      "Birth certificate",
      "Marriage certificate",
    ]);
    expect(personal[0]!.lines[0]).toBe("National ID · Expires 2027-01-01");
    expect(personal[0]!.tags.map((t) => t.label)).toEqual(["Expiring soon"]);
    expect(personal[1]!.tags.map((t) => t.label)).toEqual(["Missing"]);
    expect(personal[2]!.tags.map((t) => t.label)).toEqual(["Optional"]);
    const assumption = sections.find((s) => s.key === "employment")!.rows[0]!;
    expect(assumption.tags.map((t) => t.label)).toEqual(["Not signed"]);
    expect(assumption.actions.signed).toEqual({ clear: false });
  });

  it("puts every action in the menu for HR and only view and download for others", () => {
    const checklist = [
      slot({
        itemType: "COPY_OF_ID",
        status: "UPLOADED",
        sourceKind: "credential",
        credentialId: "id-copy",
        downloadHref: "/c/id-copy",
      }),
      slot({ itemType: "MARRIAGE_CERTIFICATE", allowsNotApplicable: true }),
    ];
    const hr = buildEmployeeFileCv(input({ checklist })).find((s) => s.key === "personal")!.rows;
    expect(hr[0]!.actions.upload).toEqual({ kind: "credential", itemType: "COPY_OF_ID", replace: true });
    expect(hr[0]!.actions.edit).toBe("/people/employees/e1/credentials/id-copy/edit");
    expect(hr[1]!.actions.upload?.replace).toBe(false);
    expect(hr[1]!.actions.notApplicable).toEqual({ itemType: "MARRIAGE_CERTIFICATE", set: true });

    const own = buildEmployeeFileCv(input({ canManage: false, checklist })).find(
      (s) => s.key === "personal",
    )!.rows;
    expect(own[0]!.actions).toEqual({
      view: { href: "/c/id-copy", mimeType: null },
      download: "/c/id-copy",
      open: undefined,
      edit: undefined,
      upload: undefined,
      notApplicable: undefined,
      signed: undefined,
      newLetter: undefined,
      versions: undefined,
      delete: undefined,
    });
  });

  it("lets an employee upload their own ID and delete only what they added", () => {
    const sections = buildEmployeeFileCv(
      input({
        canManage: false,
        selfService: true,
        selfUserId: "me",
        credentials: [
          credential("mine", { addedByUserId: "me" }),
          credential("hr", { addedByUserId: "hr-user" }),
          credential("old", { addedByUserId: null }),
        ],
        checklist: [
          slot({ itemType: "COPY_OF_ID" }),
          slot({ itemType: "WORK_PERMIT", status: "UPLOADED", sourceKind: "credential", credentialId: "permit", downloadHref: "/c/permit", details: { referenceNumber: null, issueDate: null, expiryDate: null, expiryStatus: "OK", addedByUserId: "me" } }),
          slot({ itemType: "BIRTH_CERTIFICATE" }),
        ],
      }),
    );
    const rows = sections.flatMap((section) => section.rows);
    const actions = (key: string) => rows.find((row) => row.key === key)!.actions;
    expect(actions("credential:mine").delete).toMatchObject({ kind: "credential", id: "mine", self: true });
    expect(actions("credential:hr").delete).toBeUndefined();
    expect(actions("credential:old").delete).toBeUndefined();
    expect(actions("credential:mine").edit).toBeUndefined();
    expect(actions("checklist:COPY_OF_ID").upload).toEqual({ kind: "credential", itemType: "COPY_OF_ID", replace: false });
    expect(actions("checklist:WORK_PERMIT").upload).toMatchObject({ replace: true });
    expect(actions("checklist:WORK_PERMIT").delete).toMatchObject({ id: "permit", self: true });
    expect(actions("checklist:BIRTH_CERTIFICATE").upload).toBeUndefined();
  });

  it("keeps an ID copy HR filed out of the employee's reach", () => {
    const rows = buildEmployeeFileCv(
      input({
        canManage: false,
        selfService: true,
        selfUserId: "me",
        checklist: [
          slot({ itemType: "COPY_OF_ID", status: "UPLOADED", sourceKind: "credential", credentialId: "id1", downloadHref: "/c/id1", details: { referenceNumber: null, issueDate: null, expiryDate: null, expiryStatus: "OK", addedByUserId: null } }),
        ],
      }),
    ).flatMap((section) => section.rows);
    const id = rows.find((row) => row.key === "checklist:COPY_OF_ID")!.actions;
    expect(id.upload).toBeUndefined();
    expect(id.delete).toBeUndefined();
  });

  it("lets HR delete records, filed documents and uploaded slot files", () => {
    const sections = buildEmployeeFileCv(
      input({
        qualifications: [qualification("q1", {})],
        credentials: [credential("lic")],
        checklist: [
          slot({ itemType: "COPY_OF_ID", status: "UPLOADED", sourceKind: "credential", credentialId: "id-copy", downloadHref: "/c/id-copy" }),
          slot({ itemType: "BIRTH_CERTIFICATE" }),
          slot({ itemType: "RESUME", status: "UPLOADED", sourceKind: "attachment", downloadHref: "/f/resume" }),
        ],
      }),
    );
    const rows = sections.flatMap((section) => section.rows);
    const target = (key: string) => rows.find((row) => row.key === key)!.actions.delete;
    expect(target("qualification:q1")).toMatchObject({ kind: "qualification", id: "q1" });
    expect(target("credential:lic")).toMatchObject({ kind: "credential", id: "lic" });
    expect(target("checklist:COPY_OF_ID")).toMatchObject({ kind: "credential", id: "id-copy" });
    expect(target("checklist:RESUME")).toMatchObject({ kind: "slotFile", id: "RESUME" });
    expect(target("checklist:BIRTH_CERTIFICATE")).toBeUndefined();
  });

  it("shows an empty education line with an Add action when no qualification is filed", () => {
    const education = buildEmployeeFileCv(
      input({ checklist: [slot({ itemType: "ACADEMIC_CERTIFICATES" })] }),
    ).find((s) => s.key === "education")!;
    expect(education.rows[0]!.title).toBe("No qualifications on file");
    expect(education.rows[0]!.actions.add?.href).toBe("/people/employees/e1/qualifications/new");
  });

  it("filters to what needs doing", () => {
    const sections = buildEmployeeFileCv(
      input({
        facet: "incomplete",
        // The page filters records by facet before building the CV.
        qualifications: [],
        checklist: [
          slot({ itemType: "COPY_OF_ID", status: "UPLOADED" }),
          slot({ itemType: "BIRTH_CERTIFICATE" }),
        ],
      }),
    );
    expect(sections.map((s) => s.key)).toEqual(["personal"]);
    expect(sections[0]!.rows.map((r) => r.title)).toEqual(["Birth certificate"]);
  });

  it("summarises the required documents", () => {
    expect(cvSummaryLine({ completeCount: 3, totalCount: 5 })).toBe(
      "3 of 5 required on file · 2 missing",
    );
    expect(cvSummaryLine({ completeCount: 4, totalCount: 4 })).toBe(
      "All 4 required documents on file",
    );
    expect(monthYear("2026-03-14")).toBe("Mar 2026");
  });
});

describe("new employee file documents", () => {
  const base = { overrides: [], qualifications: [], credentials: [], correspondences: [] };

  it("asks non-nationals for a work permit, and no one else", () => {
    const types = (isNonNational: boolean) =>
      resolveEmployeeFileChecklist({ ...base, isNonNational }).map((item) => item.itemType);
    expect(types(true)).toContain("WORK_PERMIT");
    expect(types(false)).not.toContain("WORK_PERMIT");
  });

  it("matches a work permit filed as a credential", () => {
    const [permit] = resolveEmployeeFileChecklist({
      ...base,
      isNonNational: true,
      credentials: [{ id: "c1", name: "Work Permit", hasAttachment: true, employeeVisible: true }],
      packItems: [{ itemType: "WORK_PERMIT", required: true, sortOrder: 25 }],
    });
    expect(permit).toMatchObject({ status: "UPLOADED", credentialId: "c1" });
  });

  it("counts a résumé once its file is attached", () => {
    const resolve = (storageKey: string | null) =>
      resolveEmployeeFileChecklist({
        ...base,
        packItems: [{ itemType: "RESUME", required: false, sortOrder: 45 }],
        overrides: [
          {
            itemType: "RESUME",
            notApplicable: false,
            notes: null,
            qualificationDocumentId: null,
            credentialId: null,
            correspondenceId: null,
            fileName: storageKey ? "cv.pdf" : null,
            storageKey,
            employeeVisible: true,
            assumptionOfDutySignedAt: null,
          },
        ],
      })[0]!.status;
    expect(resolve("key")).toBe("UPLOADED");
    expect(resolve(null)).toBe("MISSING");
  });

  it("keeps the standard pack to the original five documents", () => {
    expect(resolveEmployeeFileChecklist(base).map((item) => item.itemType)).toEqual([
      "ACADEMIC_CERTIFICATES",
      "COPY_OF_ID",
      "BIRTH_CERTIFICATE",
      "MARRIAGE_CERTIFICATE",
      "ASSUMPTION_OF_DUTY",
    ]);
  });
});
