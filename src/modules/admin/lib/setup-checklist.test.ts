import { describe, expect, it } from "vitest";

import { settingsGroups, SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";
import {
  applySetupChange,
  buildSetupChecklist,
  parseSetupChecklist,
  type SetupChecklistState,
  type SetupFacts,
} from "@/src/modules/admin/lib/setup-checklist";

const NEW: SetupFacts = {
  organisationName: "Northgate Supplies Ltd",
  departments: 0,
  positions: 0,
  otherApprovers: [],
  leaveTypes: 0,
  holidays: { year: 2027, count: 0 },
  people: 0,
  withoutManager: 0,
  rates: { years: [2027], missing: [], year: 2027 },
  ratesCheckedBy: null,
  filing: { bir: false, nis: false },
  salaryFileOn: false,
  payReady: { ready: 0, total: 0 },
  emailOn: false,
  backup: null,
  theme: null,
};
const READY: SetupFacts = {
  ...NEW,
  departments: 4,
  positions: 11,
  otherApprovers: ["Joel Baptiste"],
  leaveTypes: 5,
  holidays: { year: 2027, count: 14 },
  people: 23,
  ratesCheckedBy: { name: "Dana Moore", on: "4 Jan 2027" },
  filing: { bir: true, nis: true },
  salaryFileOn: true,
  payReady: { ready: 23, total: 23 },
};
const NONE: SetupChecklistState = { ratesChecked: null, skipped: {} };
const MARK = { byUserId: "u1", at: "2027-01-04T12:00:00.000Z" };
const step = (facts: Partial<SetupFacts>, id: string, state = NONE) =>
  buildSetupChecklist({ ...NEW, ...facts }, state).steps.find((item) => item.id === id)!;

describe("setup checklist", () => {
  it("starts with the name done and points at the first thing missing", () => {
    const list = buildSetupChecklist(NEW, NONE);
    expect([list.done, list.total]).toEqual([1, 10]);
    expect(list.next?.id).toBe("departments");
    expect(step({}, "managers").found).toBe("Waits for your people");
    expect(step({}, "pay-details").done).toBe(false);
  });

  it("is ready for a pay run with the good-to-have steps still open", () => {
    const list = buildSetupChecklist(READY, NONE);
    expect([list.done, list.total, list.next]).toEqual([10, 10, null]);
    expect(list.steps.filter((item) => !item.done).map((item) => item.id)).toEqual(["email", "backups", "colours"]);
  });

  it("does not tick a step that is only part done", () => {
    expect(step({ departments: 2 }, "departments")).toMatchObject({ done: false, found: "2 departments, 0 positions" });
    expect(step({ leaveTypes: 1 }, "leave")).toMatchObject({ done: false, found: "1 leave type, no holidays in 2027" });
    expect(step({ people: 3, withoutManager: 1 }, "managers")).toMatchObject({ done: false, found: "1 person has no manager set" });
    expect(step({ filing: { bir: true, nis: false } }, "filing")).toMatchObject({ done: false, found: "NIS number or address is missing" });
    expect(step({ payReady: { ready: 2, total: 3 } }, "pay-details").done).toBe(false);
    expect(step({ backup: { on: "4 Jan 2027", offServer: false } }, "backups").done).toBe(false);
  });

  it("lets the rates be checked only when they are all there", () => {
    expect(step({}, "rates")).toMatchObject({ done: false, canCheck: true, found: "Filled in for 2027, not checked" });
    const gap = { rates: { years: [], missing: ["PAYE", "NIS"], year: 2027 }, ratesCheckedBy: READY.ratesCheckedBy };
    expect(step(gap, "rates")).toMatchObject({ done: false, canCheck: false, found: "No PAYE and NIS rates for 2027" });
    expect(step(READY, "rates")).toMatchObject({ done: true, canCheck: false, found: "Checked by Dana Moore, 4 Jan 2027" });
  });

  it("leaves a step that is not needed out of the count, and brings it back", () => {
    const off = applySetupChange(NONE, { kind: "skip", step: "bank", on: true }, MARK);
    const list = buildSetupChecklist(NEW, off);
    expect(list.total).toBe(9);
    expect(list.skipped).toEqual([{ id: "bank", title: "Paying through the bank" }]);
    expect(applySetupChange(off, { kind: "skip", step: "bank", on: false }, MARK)).toEqual(NONE);
    // Set up after all: done, not "not needed".
    expect(buildSetupChecklist(READY, off)).toMatchObject({ done: 10, total: 10, skipped: [] });
  });

  it("only offers to skip what an organisation can do without", () => {
    expect(buildSetupChecklist(NEW, NONE).steps.filter((item) => item.canSkip).map((item) => item.id)).toEqual(["bank", "email", "backups", "colours"]);
  });

  it("reads back what it stored and ignores anything else", () => {
    const state = applySetupChange(applySetupChange(NONE, { kind: "rates", on: true }, MARK), { kind: "skip", step: "email", on: true }, MARK);
    expect(parseSetupChecklist(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseSetupChecklist({ ratesChecked: true, skipped: { people: MARK, email: "yes", toString: MARK } })).toEqual(NONE);
    expect(parseSetupChecklist(null)).toEqual(NONE);
  });

  it("is in the Settings menu for the people who can use it", () => {
    const item = settingsGroups[0]!.items[0]!;
    expect(item.href).toBe("/settings/setup");
    for (const code of item.anyOf) expect(SETTINGS_ACCESS_PERMISSIONS).toContain(code);
  });
});
