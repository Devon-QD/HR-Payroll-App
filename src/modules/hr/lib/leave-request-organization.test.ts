import { describe, expect, it } from "vitest";

import {
  assertLeaveRequestSameOrganization,
  isActorOwnLeaveRequest,
  LEAVE_REQUEST_OUTSIDE_ORGANIZATION_MESSAGE,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";

describe("assertLeaveRequestSameOrganization", () => {
  it("prefers the employee organization over the user account", () => {
    expect(
      resolveActorOrganizationId({
        organizationId: "user-org",
        employee: { organizationId: "employee-org" },
      }),
    ).toBe("employee-org");
  });

  it("allows a request in the actor organization", () => {
    expect(assertLeaveRequestSameOrganization("org-a", "org-a")).toEqual({
      ok: true,
    });
  });

  it("rejects a request from another organization", () => {
    expect(assertLeaveRequestSameOrganization("org-b", "org-a")).toEqual({
      ok: false,
      message: LEAVE_REQUEST_OUTSIDE_ORGANIZATION_MESSAGE,
    });
  });

  it("fails closed when the actor has no organization", () => {
    expect(assertLeaveRequestSameOrganization("org-a", null).ok).toBe(false);
  });
});

describe("isActorOwnLeaveRequest", () => {
  it("matches the actor employee to the request employee", () => {
    expect(isActorOwnLeaveRequest("emp-1", "emp-1")).toBe(true);
    expect(isActorOwnLeaveRequest("emp-1", "emp-2")).toBe(false);
    expect(isActorOwnLeaveRequest(null, "emp-1")).toBe(false);
  });
});
