import { describe, expect, it, vi } from "vitest";

import { cachedUserOrganization, withAuditOrganization } from "@/src/lib/audit-organization";

function lookups(user: string | null, session: string | null) {
  return {
    userOrganization: vi.fn(async () => user),
    sessionOrganization: vi.fn(async () => session),
  };
}

describe("audit entries carry their organisation", () => {
  it("leaves a given organisation alone", async () => {
    const l = lookups("org-user", "org-session");
    const data = { userId: "u1", organizationId: "org-given", action: "UPDATE" };
    expect(await withAuditOrganization(data, l)).toBe(data);
    expect(l.userOrganization).not.toHaveBeenCalled();
  });

  it("takes the user's organisation first", async () => {
    const l = lookups("org-user", "org-session");
    expect(await withAuditOrganization({ userId: "u1", action: "UPDATE" }, l)).toEqual({
      userId: "u1",
      action: "UPDATE",
      organizationId: "org-user",
    });
    expect(l.sessionOrganization).not.toHaveBeenCalled();
  });

  it("falls back to the session, and to nothing", async () => {
    expect(await withAuditOrganization({ action: "UPDATE" }, lookups(null, "org-session"))).toEqual({
      action: "UPDATE",
      organizationId: "org-session",
    });
    const data = { action: "UPDATE" };
    expect(await withAuditOrganization(data, lookups(null, null))).toBe(data);
  });

  it("uses a relation when the entry names its user as a relation", async () => {
    expect(
      await withAuditOrganization({ user: { connect: { id: "u1" } }, action: "UPDATE" }, lookups("org-user", null)),
    ).toEqual({
      user: { connect: { id: "u1" } },
      action: "UPDATE",
      organization: { connect: { id: "org-user" } },
    });
  });

  it("looks each user up once", async () => {
    const load = vi.fn(async (userId: string) => (userId === "u1" ? "org-1" : null));
    const cached = cachedUserOrganization(load);
    expect(await cached("u1")).toBe("org-1");
    expect(await cached("u1")).toBe("org-1");
    expect(await cached("missing")).toBeNull();
    expect(await cached("missing")).toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
  });
});
