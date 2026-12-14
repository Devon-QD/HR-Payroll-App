import { describe, expect, it } from "vitest";

import { readMinimumChanges, readPeopleCount } from "@/src/modules/hr/lib/leave-cover";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

describe("leave cover limits", () => {
  it("reads whole numbers and blanks, and refuses anything else", () => {
    expect(readPeopleCount(" 3 ")).toEqual({ ok: true, value: 3 });
    expect(readPeopleCount("")).toEqual({ ok: true, value: null });
    expect(readPeopleCount(null)).toEqual({ ok: true, value: null });
    expect(readPeopleCount("0")).toEqual({ ok: true, value: 0 });
    for (const bad of ["-1", "1.5", "two", "99999"]) expect(readPeopleCount(bad)).toEqual({ ok: false });
    expect(readPeopleCount("0", 1)).toEqual({ ok: false });
  });

  it("returns only the departments that changed", () => {
    const result = readMinimumChanges(form({ "minimum:a": "2", "was:a": "2", "minimum:b": "3", "was:b": "", "minimum:c": "", "was:c": "1", other: "9" }));
    expect(result).toEqual({ ok: true, changes: [{ departmentId: "b", from: null, to: 3 }, { departmentId: "c", from: 1, to: null }] });
  });

  it("refuses the whole form when one number is wrong", () => {
    expect(readMinimumChanges(form({ "minimum:a": "x", "was:a": "" })).ok).toBe(false);
  });
});
