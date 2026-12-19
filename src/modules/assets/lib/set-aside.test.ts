import { describe, expect, it } from "vitest";

import { assignSetAsideRefusal, setAsideRefusal } from "./set-aside";

describe("setting assets aside for starters", () => {
  const free = { status: "AVAILABLE", parentAssetId: null, setAsideForEmployeeId: null };
  it("sets aside only available, free-standing assets not already kept", () => {
    expect(setAsideRefusal(free, "e1")).toBeNull();
    expect(setAsideRefusal({ ...free, status: "ASSIGNED" }, "e1")).toMatch(/available/);
    expect(setAsideRefusal({ ...free, parentAssetId: "kit" }, "e1")).toMatch(/part of/);
    expect(setAsideRefusal({ ...free, setAsideForEmployeeId: "e1" }, "e1")).toMatch(/already/);
    expect(setAsideRefusal({ ...free, setAsideForEmployeeId: "e2" }, "e1")).toMatch(/someone else/);
  });

  it("assigns a kept asset only to the person it is kept for", () => {
    const kept = { setAsideForEmployeeId: "e1" };
    expect(assignSetAsideRefusal(kept, { kind: "employee", employeeId: "e1" }, "Ann Lee")).toBeNull();
    expect(assignSetAsideRefusal(kept, { kind: "employee", employeeId: "e2" }, "Ann Lee")).toMatch(/set aside for Ann Lee/);
    expect(assignSetAsideRefusal(kept, { kind: "location", employeeId: null }, null)).toMatch(/someone joining/);
    expect(assignSetAsideRefusal({ setAsideForEmployeeId: null }, { kind: "location", employeeId: null }, null)).toBeNull();
  });
});
