import { describe, expect, it } from "vitest";

import { changesWhatWasChecked, readPolicySource, sourceProblem, type CitedSource } from "./policy-source";
import { PROFILE_TEMPLATES, TEMPLATE_SOURCES } from "./policy-templates";
import { checkProfileAmounts } from "./profile-amount";

const read = (values: Record<string, string>) => readPolicySource((key) => ({ kind: "CIRCULAR", title: "Leave circular", ...values })[key] ?? "");
const source = (values: Partial<CitedSource> = {}): CitedSource => ({ id: "s", title: "Leave circular", status: "VERIFIED", effectiveFrom: null, endsOn: null, ...values });

describe("policy sources", () => {
  it("reads what was typed, and refuses unsafe links and impossible dates", () => {
    expect(read({ link: "https://example.com/a.pdf", issuedOn: "2006-05-18" })).toMatchObject({ title: "Leave circular", link: "https://example.com/a.pdf", referenceNumber: null });
    const wrong: Record<string, string>[] = [{ title: "" }, { kind: "RUMOUR" }, { link: "javascript:alert(1)" }, { link: "file:///etc/passwd" }, { issuedOn: "2026-02-30" }, { effectiveFrom: "2026-02-01", endsOn: "2026-01-01" }];
    for (const bad of wrong) expect(typeof read(bad)).toBe("string");
  });

  it("a change to anything but the notes needs checking again", () => {
    const before = read({});
    if (typeof before === "string") throw new Error(before);
    expect(changesWhatWasChecked(before, { ...before, notes: "Seen" })).toBe(false);
    expect(changesWhatWasChecked(before, { ...before, link: "https://example.com" })).toBe(true);
  });

  it("supports a rule only when checked and in force on its first day", () => {
    expect(sourceProblem(source(), "2027-01-01")).toBeNull();
    expect(sourceProblem(source({ status: "NEEDS_REVIEW" }), "2027-01-01")).toContain("needs HR review");
    expect(sourceProblem(source({ status: "NOT_IN_FORCE" }), "2027-01-01")).toContain("not in force");
    expect(sourceProblem(source({ effectiveFrom: "2027-02-01" }), "2027-01-01")).toContain("only takes effect");
    expect(sourceProblem(source({ endsOn: "2027-01-01" }), "2027-01-01")).toContain("ended");
    expect(sourceProblem(source({ endsOn: "2027-01-02" }), "2027-01-01")).toBeNull();
  });
});

describe("templates", () => {
  it("every number cites a listed source and clause, and no source starts as checked", () => {
    const keys = new Set(TEMPLATE_SOURCES.map((row) => row.key));
    for (const template of PROFILE_TEMPLATES) {
      expect(template.description).toMatch(/needs HR review/i);
      for (const key of template.sourceKeys) expect(keys).toContain(key);
      for (const amount of template.amounts) {
        expect(template.sourceKeys).toContain(amount.sourceKey);
        expect(amount.clause).not.toBe("");
      }
    }
    expect(TEMPLATE_SOURCES.map((row) => row.status)).not.toContain("VERIFIED");
    // A Bill is never behind a number.
    const bills = TEMPLATE_SOURCES.filter((row) => row.status === "NOT_IN_FORCE").map((row) => row.key);
    expect(PROFILE_TEMPLATES.flatMap((row) => row.sourceKeys).filter((key) => bills.includes(key))).toEqual([]);
  });

  it("no two amounts fit the same person", () => {
    const types = [{ id: "VACATION", name: "Vacation", requiresBalance: true }, { id: "SICK", name: "Sick", requiresBalance: true }];
    for (const template of PROFILE_TEMPLATES) {
      const rows = template.amounts.map((row, index) => ({ id: String(index), leaveTypeId: row.category, daysPerYear: row.daysPerYear, minimumServiceMonths: row.minimumServiceMonths ?? 0, maximumServiceMonths: row.maximumServiceMonths ?? null, minimumSalary: row.minimumSalary ?? null, maximumSalary: row.maximumSalary ?? null, jobClassificationId: null, prorateFirstYear: true, prorateFinalYear: true }));
      expect(checkProfileAmounts(rows, types, [])).toEqual([]);
    }
  });
});
