import { describe, expect, it } from "vitest";

import { filterPeople, readFilters, sortItems, sortPeople, type OverviewItem, type OverviewPerson } from "@/src/modules/hr/lib/lifecycle-overview";

const TODAY = "2026-12-14";
const item = (over: Partial<OverviewItem> = {}): OverviewItem => ({ key: "k", kind: "DOCUMENTS", label: "Documents", detail: null, href: "/x", due: null, overdue: false, urgent: false, who: null, ...over });
const person = (over: Partial<OverviewPerson> = {}): OverviewPerson => ({ id: "p", number: "1", name: "Ana", stage: "WORKING", date: null, progress: null, employmentType: "PERMANENT", departmentId: "d1", department: "Finance", positionId: null, locationId: null, officerId: null, officer: null, templateId: null, items: [], ...over });

describe("who is in the list", () => {
  it("leaves out people at work with nothing open, and keeps an open case with nothing to do", () => {
    expect(filterPeople([person(), person({ id: "j", stage: "ONBOARDING" }), person({ id: "w", items: [item()] })], {}, TODAY).map((p) => p.id)).toEqual(["j", "w"]);
  });
  it("shows only what matches once the items are filtered", () => {
    const people = [person({ id: "j", stage: "ONBOARDING" }), person({ id: "w", items: [item(), item({ kind: "PAYROLL" })] })];
    expect(filterPeople(people, { kind: "PAYROLL" }, TODAY)).toMatchObject([{ id: "w", items: [{ kind: "PAYROLL" }] }]);
  });
  it("reads due dates from today, and counts overdue as due soon", () => {
    const w = person({ items: [item({ key: "late", due: "2026-12-01", overdue: true }), item({ key: "soon", due: "2026-12-21" }), item({ key: "later", due: "2026-12-22" }), item({ key: "none" })] });
    expect(filterPeople([w], { due: "7" }, TODAY)[0]!.items.map((i) => i.key)).toEqual(["late", "soon"]);
    expect(filterPeople([w], { due: "overdue" }, TODAY)[0]!.items.map((i) => i.key)).toEqual(["late"]);
  });
  it("finds people by name or number, every word", () => {
    const people = [person({ id: "a", name: "Ana Reid", number: "N-1", items: [item()] }), person({ id: "b", name: "Ana One", number: "N-2", items: [item()] })];
    expect(filterPeople(people, { query: "REID  ana" }, TODAY).map((p) => p.id)).toEqual(["a"]);
    expect(filterPeople(people, { query: "n-2" }, TODAY).map((p) => p.id)).toEqual(["b"]);
  });
  it("ignores filters it does not know, and repeated ones", () => {
    expect(readFilters({ stage: "LEAVING", sql: "x", department: ["a", "b"], page: "2" })).toEqual({ stage: "LEAVING" });
  });
});

it("puts overdue first, then what holds somebody up, then the nearest date", () => {
  expect(sortItems([item({ key: "a" }), item({ key: "b", due: "2027-01-01" }), item({ key: "c", urgent: true }), item({ key: "d", overdue: true, due: "2026-01-01" })]).map((i) => i.key)).toEqual(["d", "c", "b", "a"]);
  expect(sortPeople([person({ id: "w" }), person({ id: "l", stage: "LEAVING" }), person({ id: "o", items: [item({ overdue: true })] })]).map((p) => p.id)).toEqual(["o", "l", "w"]);
});
