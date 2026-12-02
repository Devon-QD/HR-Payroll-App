import { describe, expect, it } from "vitest";

import { accountRoleCode, accountRoleLabel } from "@/src/components/layout/account-role";

describe("account card role", () => {
  it("title-cases role codes and keeps HR upper-case", () => {
    expect(accountRoleLabel("SUPER_ADMINISTRATOR")).toBe("Super Administrator");
    expect(accountRoleLabel("HR_PAYROLL_ADMINISTRATOR")).toBe("HR Payroll Administrator");
    expect(accountRoleLabel("EMPLOYEE")).toBe("Employee");
  });

  it("prefers the badge role, then the first role held", () => {
    expect(accountRoleCode(["EMPLOYEE", "HR_ADMINISTRATOR"])).toBe("HR_ADMINISTRATOR");
    expect(accountRoleCode(["SUPER_ADMINISTRATOR"])).toBe("SUPER_ADMINISTRATOR");
    expect(accountRoleCode([])).toBeNull();
    expect(accountRoleCode(null)).toBeNull();
  });
});
