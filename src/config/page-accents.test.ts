import { describe, expect, it } from "vitest";

import { resolvePageAccent } from "@/src/config/page-accents";

describe("resolvePageAccent", () => {
  it("maps top-level modules", () => {
    expect(resolvePageAccent("/").id).toBe("dashboard");
    expect(resolvePageAccent("/payroll/runs/1").id).toBe("payroll");
    expect(resolvePageAccent("/assets").id).toBe("assets");
    expect(resolvePageAccent("/reports/payroll/employee").id).toBe("reports");
    expect(resolvePageAccent("/contracts").id).toBe("contracts");
    expect(resolvePageAccent("/administration/settings").id).toBe("admin");
    expect(resolvePageAccent("/settings").id).toBe("admin");
    expect(resolvePageAccent("/notifications").id).toBe("notifications");
    expect(resolvePageAccent("/me/leave").id).toBe("me");
  });

  it("maps People subsections", () => {
    expect(resolvePageAccent("/people").id).toBe("people");
    expect(resolvePageAccent("/people/employees/abc").id).toBe("people");
    expect(resolvePageAccent("/people/leave").id).toBe("leave");
    expect(resolvePageAccent("/people/leave/balances").id).toBe("leave");
    expect(resolvePageAccent("/people/documents").id).toBe("documents");
    expect(resolvePageAccent("/people/team-documents").id).toBe("documents");
    expect(resolvePageAccent("/people/lifecycle").id).toBe("lifecycle");
    expect(resolvePageAccent("/people/structure").id).toBe("organization");
  });
});
