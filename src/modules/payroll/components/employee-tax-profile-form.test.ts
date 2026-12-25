import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/modules/payroll/actions/save-employee-tax-profile", () => ({
  saveEmployeeTaxProfile: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { EmployeeTaxProfileForm } from "./employee-tax-profile-form";
import type { EmployeePayrollSetup } from "@/src/modules/payroll/lib/payroll-setup-types";

function render(taxYear: number): string {
  const setup = {
    employee: { id: "e1" },
    statutoryPreview: null,
    taxProfile: { taxYear, td1Source: {}, source: "defaults" },
  } as unknown as EmployeePayrollSetup;
  return renderToStaticMarkup(
    createElement(EmployeeTaxProfileForm, { setup, yearChoices: [2026, 2027] }),
  );
}

describe("EmployeeTaxProfileForm year", () => {
  it("saves to the chosen year and says this year is not changed", () => {
    const html = render(2027);
    expect(html).toContain('name="taxYear" value="2027"');
    expect(html).toContain("Saving here does not change 2026.");
    expect(html).toContain('href="?year=2026#tax"');
  });

  it("offers next year while on this year", () => {
    const html = render(2026);
    expect(html).toContain('name="taxYear" value="2026"');
    expect(html).not.toContain("Saving here does not change");
    expect(html).toContain('href="?year=2027#tax"');
  });
});
