import { expect, it } from "vitest";

import { leaverDatesProblem } from "@/src/modules/hr/lib/leaver-dates";

it("speaks up only when two leaving dates are out of order", () => {
  expect(leaverDatesProblem({ notice: "", lastDay: "", endsOn: "" })).toBeNull();
  expect(leaverDatesProblem({ notice: "2027-01-04", lastDay: "2027-02-01", endsOn: "2027-02-28" })).toBeNull();
  expect(leaverDatesProblem({ notice: "2027-01-04", lastDay: "2027-01-04", endsOn: "2027-01-04" })).toBeNull();
  expect(leaverDatesProblem({ notice: "2027-02-04", lastDay: "2027-02-01", endsOn: "" })).toMatch(/notice/);
  expect(leaverDatesProblem({ notice: "", lastDay: "2027-02-01", endsOn: "2027-01-31" })).toMatch(/Employment ends before/);
});
