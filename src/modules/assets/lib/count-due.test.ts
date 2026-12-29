import { describe, expect, it } from "vitest";

import { addMonths, countEvery, countRow, everyText } from "./count-due";

const today = "2026-12-29";

describe("countRow", () => {
  it("is due when the longest ago has passed its time", () => {
    expect(countRow("selfServe", 1, [{ last: "2026-11-29", since: "2026-01-01" }, { last: "2026-12-20", since: "2026-01-01" }], today)).toEqual({ kind: "selfServe", every: 1, total: 2, done: 1, due: true, dueOn: "2026-12-29" });
    expect(countRow("selfServe", 1, [{ last: "2026-11-30", since: "2026-01-01" }], today)).toMatchObject({ due: false, done: 1, dueOn: "2026-12-30" });
  });
  it("gives something new its full time first", () => {
    expect(countRow("equipment", 12, [{ last: null, since: "2026-12-28" }], today)).toMatchObject({ due: false, done: 0, dueOn: "2027-12-28" });
    expect(countRow("equipment", 12, [{ last: null, since: "2025-01-01" }], today)).toMatchObject({ due: true, done: 0 });
  });
  it("leaves out what is never counted, and what is not there", () => {
    expect(countRow("supplies", 0, [{ last: null, since: "2020-01-01" }], today)).toBeNull();
    expect(countRow("supplies", 3, [], today)).toBeNull();
  });
});

it("keeps to the end of a shorter month", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
  expect(addMonths("2026-12-15", 12)).toBe("2027-12-15");
});

it("uses the register's own times, else the usual ones", () => {
  expect(countEvery(null)).toEqual({ selfServe: 1, supplies: 3, equipment: 12 });
  expect(countEvery({ countSelfServeMonths: 0, countSuppliesMonths: null, checkEquipmentMonths: 6 })).toEqual({ selfServe: 0, supplies: 3, equipment: 6 });
  expect([0, 1, 3, 12].map(everyText)).toEqual(["Never", "Every month", "Every 3 months", "Every year"]);
});
