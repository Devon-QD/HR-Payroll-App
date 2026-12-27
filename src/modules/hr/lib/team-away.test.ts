import { expect, it } from "vitest";

import { teamAway } from "@/src/modules/hr/lib/team-away";

const row = (employeeId: string, startDate: string, endDate: string) => ({ employeeId, name: employeeId, startDate, endDate });

it("splits today from soon, drops what is over, and names a person once for today", () => {
  const away = teamAway([row("b", "2027-01-25", "2027-01-26"), row("a", "2027-01-18", "2027-01-20"), row("a", "2027-01-20", "2027-01-22"), row("c", "2027-01-10", "2027-01-19")], "2027-01-20");
  expect(away.today).toEqual([row("a", "2027-01-20", "2027-01-22")]);
  expect(away.soon).toEqual([row("b", "2027-01-25", "2027-01-26")]);
});
