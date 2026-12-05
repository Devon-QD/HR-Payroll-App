import { describe, expect, it } from "vitest";

import { EMPTY_EMPLOYER_FILING, employerFilingComplete, parseEmployerFiling, validateEmployerFiling } from "@/src/modules/payroll/lib/employer-filing";

describe("employer filing details", () => {
  it("normalises BIR and PAYE numbers and flags bad ones", () => {
    const ok = validateEmployerFiling({ ...EMPTY_EMPLOYER_FILING, birNumber: "999 9990", payeNumber: "pye-12345678" });
    expect(ok.fieldErrors).toEqual({});
    expect(ok.details.birNumber).toBe("0009999990");
    expect(ok.details.payeNumber).toBe("PYE-12345678");
    const bad = validateEmployerFiling({ ...EMPTY_EMPLOYER_FILING, birNumber: "12345678901", payeNumber: "12345" });
    expect(Object.keys(bad.fieldErrors).sort()).toEqual(["birNumber", "payeNumber"]);
  });
  it("parses stored values defensively and reports completeness", () => {
    expect(parseEmployerFiling(null)).toEqual(EMPTY_EMPLOYER_FILING);
    expect(parseEmployerFiling({ tradeName: 5 }).tradeName).toBe("");
    expect(employerFilingComplete({ ...EMPTY_EMPLOYER_FILING, birNumber: "0009999990", payeNumber: "PYE-12345678" }).td4).toBe(true);
    expect(employerFilingComplete(EMPTY_EMPLOYER_FILING).nis).toBe(false);
  });
});
