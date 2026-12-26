import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { DEFAULT_DOCUMENT_REMINDERS as D } from "@/src/modules/hr/lib/document-expiry";
import { owedToHr } from "./notify-expiring-documents";

const at = (value: string) => new Date(value);
const doc = (expiryDate: string, createdAt = "2026-01-01T12:00:00Z") => ({ expiryDate, createdAt: at(createdAt) });

describe("owedToHr", () => {
  it("includes everything inside the window the first time", () => {
    expect(owedToHr([doc("2027-02-01"), doc("2027-12-01")], "2027-01-10", D, null)).toHaveLength(1);
  });
  it("sends one message a day at most", () => {
    expect(owedToHr([doc("2027-02-01")], "2027-01-10", D, at("2027-01-10T12:00:00Z"))).toEqual([]);
  });
  it("leaves out what HR was already told, until its next day", () => {
    const told = at("2027-01-05T12:00:00Z");
    expect(owedToHr([doc("2027-02-01")], "2027-01-10", D, told)).toEqual([]);
    expect(owedToHr([doc("2027-02-01")], "2027-01-25", D, told)).toHaveLength(1);
  });
  it("includes one filed after the last message", () => {
    const told = at("2027-01-09T12:00:00Z");
    expect(owedToHr([doc("2027-02-01", "2027-01-09T18:00:00Z")], "2027-01-10", D, told)).toHaveLength(1);
  });
  it("counts the day on the business clock, not UTC", () => {
    // 9 pm on the 9th in Trinidad is already the 10th in UTC.
    expect(owedToHr([doc("2027-02-09")], "2027-01-10", D, at("2027-01-10T01:00:00Z"))).toHaveLength(1);
  });
});
