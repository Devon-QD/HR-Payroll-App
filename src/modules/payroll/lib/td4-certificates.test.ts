import { describe, expect, it } from "vitest";

import { TD4_FIELDS, type Td4Record } from "@/src/modules/payroll/lib/td4";
import {
  approvableTd4Drafts,
  latestTd4Certificates,
  parseTd4Figures,
  planTd4Drafts,
  td4FieldDifferences,
  type Td4CertificateHead,
} from "@/src/modules/payroll/lib/td4-certificates";

const base: Td4Record = {
  employeeId: "e1",
  employeeNumber: "11",
  incomeYear: 2026,
  employerBirNumber: "0012345678",
  employerPayeNumber: "PYE-12345678",
  employeeBirNumber: "0099900001",
  employeeName: "Avery Stone",
  employeeAddress: "1 Street",
  employeeNisNumber: "090000001",
  totalDeductions: null,
  weeksEmployed: 22,
  remuneration: 87200,
  commission: null,
  allowanceIt76: null,
  travelAllowance: 6400,
  otherAllowance: 6400,
  previousIncome: null,
  savingsPlan: null,
  grossEarnings: 100000,
  employerContributions: null,
  travelDispensation: null,
  employeeContributions: null,
  nisDeducted: 3051,
  incomeTax: 17244,
  healthSurchargeWeeks: 18,
  healthSurchargeWeeksHigher: 18,
  healthSurchargeWeeksLower: 0,
  healthSurchargeAmount: 148.5,
  td4Type: "Income",
  weeksFrom: "2026-08-01",
};
const e2: Td4Record = { ...base, employeeId: "e2", employeeName: "Riley Hart" };
const e3: Td4Record = { ...base, employeeId: "e3", employeeName: "Sam Lee" };
const e4: Td4Record = { ...base, employeeId: "e4", employeeName: "Taylor Lane" };

describe("TD4 certificate drafts", () => {
  it("creates, refreshes, leaves alone and flags approved certificates that changed", () => {
    const latest = new Map<string, Td4CertificateHead>([
      ["e1", { id: "c1", employeeId: "e1", version: 1, status: "DRAFT", figures: { ...base, incomeTax: 1 } }],
      ["e2", { id: "c2", employeeId: "e2", version: 1, status: "DRAFT", figures: e2 }],
      ["e3", { id: "c3", employeeId: "e3", version: 1, status: "ISSUED", figures: { ...e3, weeksEmployed: 52 } }],
      ["e4", { id: "c4", employeeId: "e4", version: 2, status: "SUPERSEDED", figures: e4 }],
    ]);
    const plan = planTd4Drafts([base, e2, e3, e4, { ...base, employeeId: "e5" }], latest);
    expect(plan.refresh.map((row) => row.id)).toEqual(["c1"]);
    expect(plan.unchanged).toEqual(["c2"]);
    expect(plan.changedAfterApproval).toEqual(["e3"]);
    expect(plan.create.map((row) => [row.record.employeeId, row.version])).toEqual([["e4", 3], ["e5", 1]]);
  });

  it("an issued certificate whose figures still match is left alone", () => {
    const latest = new Map<string, Td4CertificateHead>([["e1", { id: "c1", employeeId: "e1", version: 1, status: "ISSUED", figures: { ...base, weeksFrom: "2026-09-01" } }]]);
    const plan = planTd4Drafts([base], latest);
    expect(plan).toEqual({ create: [], refresh: [], unchanged: [], changedAfterApproval: [] });
  });

  it("approves only drafts that still match the live TD4", () => {
    const result = approvableTd4Drafts(
      [
        { id: "c1", employeeId: "e1", figures: base },
        { id: "c2", employeeId: "e2", figures: { ...e2, grossEarnings: 1 } },
        { id: "c9", employeeId: "gone", figures: base },
      ],
      [base, e2],
    );
    expect(result).toEqual({ ok: ["c1"], stale: ["c2", "c9"] });
  });

  it("picks the newest version per employee and reads frozen figures back", () => {
    const latest = latestTd4Certificates([
      { employeeId: "e1", version: 1, status: "SUPERSEDED" as const },
      { employeeId: "e1", version: 2, status: "ISSUED" as const },
    ]);
    expect(latest.get("e1")?.version).toBe(2);
    expect(parseTd4Figures(JSON.parse(JSON.stringify(base)))?.grossEarnings).toBe(100000);
    expect(parseTd4Figures({ employeeId: "x" })).toBeNull();
  });

  it("lists the fields an amendment changes", () => {
    expect(td4FieldDifferences(base, { ...base, incomeTax: 17000, weeksEmployed: 21 }, TD4_FIELDS)).toEqual([
      { label: "Weeks Employed", before: "22", after: "21" },
      { label: "Income Tax", before: "17244.00", after: "17000.00" },
    ]);
  });
});
