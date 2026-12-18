import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({ getUserCapabilities: vi.fn() }));

import {
  canIssueType,
  canRegisterType,
  isAssignedToType,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";

function viewer(overrides: Partial<RegistryViewer> = {}): RegistryViewer {
  return {
    userId: "u-ann",
    organizationId: "org",
    departmentId: "d-finance",
    timeZone: "America/Port_of_Spain",
    settings: {} as RegistryViewer["settings"],
    canGenerate: true,
    canViewDepartment: false,
    canViewAll: false,
    canViewConfidential: false,
    canEdit: false,
    canCancel: false,
    canExport: false,
    canManage: false,
    canManageNumbering: false,
    canRegister: true,
    canReserve: false,
    canCorrect: false,
    canDelete: false,
    canRestore: false,
    canLegalHold: false,
    canImport: false,
    canViewAudit: false,
    ...overrides,
  };
}

const type = (issuingDepartmentIds: string[], issuingUserIds: string[]) => ({
  isActive: true,
  sequenceId: "seq",
  issuerMode: "INTERNAL",
  issuingDepartmentIds,
  issuingUserIds,
});

describe("who a reference type is assigned to", () => {
  it("is open to every issuer when no department or person is chosen", () => {
    expect(isAssignedToType(viewer(), type([], []))).toBe(true);
    expect(isAssignedToType(viewer(), { issuingDepartmentIds: [], issuingUserIds: null })).toBe(true);
  });

  it("lets staff of a chosen department use it", () => {
    expect(canIssueType(viewer(), type(["d-finance"], []))).toBe(true);
    expect(canIssueType(viewer({ departmentId: "d-hr" }), type(["d-finance"], []))).toBe(false);
  });

  it("lets a named person use it on their own", () => {
    expect(canIssueType(viewer({ departmentId: "d-hr" }), type([], ["u-ann"]))).toBe(true);
    expect(canIssueType(viewer({ userId: "u-bob", departmentId: "d-hr" }), type([], ["u-ann"]))).toBe(false);
  });

  it("combines a department with named people from outside it", () => {
    const shared = type(["d-finance"], ["u-cara"]);
    expect(canIssueType(viewer({ userId: "u-ann", departmentId: "d-finance" }), shared)).toBe(true);
    expect(canIssueType(viewer({ userId: "u-cara", departmentId: "d-legal" }), shared)).toBe(true);
    expect(canIssueType(viewer({ userId: "u-dan", departmentId: "d-legal" }), shared)).toBe(false);
    expect(canIssueType(viewer({ userId: "u-eve", departmentId: null }), shared)).toBe(false);
  });

  it("still needs the permission to issue", () => {
    expect(canIssueType(viewer({ canGenerate: false }), type([], ["u-ann"]))).toBe(false);
  });

  it("keeps Registry administrators able to use it", () => {
    expect(canIssueType(viewer({ userId: "u-admin", departmentId: null, canManage: true }), type([], ["u-ann"]))).toBe(true);
  });

  it("applies the same people to registering an existing number", () => {
    expect(canRegisterType(viewer({ departmentId: "d-hr" }), type([], ["u-ann"]))).toBe(true);
    expect(canRegisterType(viewer({ userId: "u-bob", departmentId: "d-hr" }), type([], ["u-ann"]))).toBe(false);
  });
});
