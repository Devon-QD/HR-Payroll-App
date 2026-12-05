import { describe, expect, it } from "vitest";

import {
  compareParallelPayroll,
  parseTrustedPayrollCsv,
} from "@/src/modules/payroll/lib/parallel-payroll-compare";

describe("parallel payroll compare", () => {
  it("parses trusted CSV and reports cent diffs", () => {
    const trusted = parseTrustedPayrollCsv(`employeeNumber,grossPay,totalDeductions,netPay
E001,10000,3000,7000
E002,8000,2000,6000`);

    const result = compareParallelPayroll({
      trusted,
      qnxus: [
        {
          employeeNumber: "E001",
          grossPay: 10000,
          totalDeductions: 3000,
          netPay: 7000.01,
        },
        {
          employeeNumber: "E002",
          grossPay: 8000,
          totalDeductions: 2000,
          netPay: 6000,
        },
      ],
    });

    expect(result.matchedEmployees).toBe(2);
    expect(result.diffs).toHaveLength(1);
    expect(result.diffs[0]?.field).toBe("netPay");
    expect(result.diffs[0]?.deltaCents).toBe(-1);
  });
});
