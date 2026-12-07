import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  effectiveCostCertainty,
  effectiveDatePrecision,
  formatHistoricalDate,
  identifierKey,
  normalizeCost,
  normalizeHistoricalDate,
  summarizeCosts,
} from "@/src/modules/assets/lib/asset-certainty";
import { ASSET_CONDITIONS } from "@/src/modules/assets/lib/asset-enums";
import {
  assignmentStatus,
  lifecycleStatus,
  operationalStatus,
  verificationStatus,
} from "@/src/modules/assets/lib/asset-state";

describe("historical dates", () => {
  it("never claims more precision than was recorded", () => {
    expect(formatHistoricalDate("2026-12-06", "EXACT")).toBe("6 Dec 2026");
    expect(formatHistoricalDate("2019-03-01", "MONTH")).toBe("Mar 2019");
    expect(formatHistoricalDate("2019-01-01", "YEAR")).toBe("2019");
    expect(formatHistoricalDate("2019-03-14", "ESTIMATED")).toBe("About 14 Mar 2019");
    expect(formatHistoricalDate(null, "UNKNOWN")).toBe("Unknown");
    expect(formatHistoricalDate(null, "NOT_APPLICABLE")).toBe("Not applicable");
    expect(formatHistoricalDate(null, null)).toBe("Not recorded");
  });

  it("reads a date saved before precision existed as recorded, and no date as not recorded", () => {
    expect(effectiveDatePrecision("2024-05-01", null)).toBe("EXACT");
    expect(effectiveDatePrecision(null, null)).toBeNull();
  });

  it("stores a year-only date without inventing a month or day", () => {
    expect(normalizeHistoricalDate("Purchase date", "2019", "YEAR")).toEqual({ ok: true, value: { date: "2019-01-01", precision: "YEAR" } });
    expect(normalizeHistoricalDate("Purchase date", "2019-07-23", "YEAR")).toEqual({ ok: true, value: { date: "2019-01-01", precision: "YEAR" } });
    expect(normalizeHistoricalDate("Purchase date", "2019-07", "MONTH")).toEqual({ ok: true, value: { date: "2019-07-01", precision: "MONTH" } });
  });

  it("keeps unknown apart from empty, and asks for a date when one is claimed", () => {
    expect(normalizeHistoricalDate("Issue date", "2020-01-01", "UNKNOWN")).toEqual({ ok: true, value: { date: null, precision: "UNKNOWN" } });
    expect(normalizeHistoricalDate("Issue date", "", null)).toEqual({ ok: true, value: { date: null, precision: null } });
    expect(normalizeHistoricalDate("Issue date", "", "EXACT").ok).toBe(false);
    expect(normalizeHistoricalDate("Issue date", "2020-13-01", "EXACT").ok).toBe(false);
    expect(normalizeHistoricalDate("Issue date", "2020-02-02", "SOMETIME").ok).toBe(false);
  });
});

describe("costs", () => {
  it("never treats an unknown cost as zero", () => {
    expect(normalizeCost("", "UNKNOWN")).toEqual({ ok: true, value: { cost: null, certainty: "UNKNOWN" } });
    expect(normalizeCost("", "CONFIRMED_ZERO")).toEqual({ ok: true, value: { cost: "0", certainty: "CONFIRMED_ZERO" } });
    expect(normalizeCost("0", null).ok).toBe(false);
    expect(normalizeCost("1,250.50", null)).toEqual({ ok: true, value: { cost: "1250.50", certainty: "KNOWN" } });
    expect(normalizeCost("900", "ESTIMATED")).toEqual({ ok: true, value: { cost: "900", certainty: "ESTIMATED" } });
    expect(normalizeCost("", "ESTIMATED").ok).toBe(false);
    expect(effectiveCostCertainty("1200.00", null)).toBe("KNOWN");
    expect(effectiveCostCertainty(null, null)).toBeNull();
  });

  it("totals known and estimated costs apart and counts the gaps", () => {
    expect(
      summarizeCosts([
        { cost: "1000.00", certainty: null },
        { cost: "500", certainty: "ESTIMATED" },
        { cost: null, certainty: "UNKNOWN" },
        { cost: "0", certainty: "CONFIRMED_ZERO" },
        { cost: null, certainty: null },
      ]),
    ).toEqual({ known: 1000, estimated: 500, unknownCount: 1, notRecordedCount: 1 });
  });
});

describe("identifier keys", () => {
  it("matches serials typed differently, and never matches placeholders", () => {
    expect(identifierKey("pf-4x 7821")).toBe("PF4X7821");
    expect(identifierKey("PF4X7821")).toBe(identifierKey("pf 4x-7821"));
    for (const placeholder of ["", "  ", "N/A", "n.a.", "Unknown", "none", "-", "TBD", "not recorded"]) {
      expect(identifierKey(placeholder)).toBeNull();
    }
  });

  it("uses the same placeholder list as the database trigger", () => {
    const sql = readFileSync(
      path.resolve(__dirname, "../../../../prisma/migrations/20261228090000_asset_foundation/migration.sql"),
      "utf8",
    );
    const list = /k IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    const inSql = list.split(",").map((v) => v.trim().replace(/'/g, "")).sort();
    const inTs = ["NA", "NONE", "NIL", "NULL", "UNKNOWN", "NOTRECORDED", "NOTFOUND", "NOTAPPLICABLE", "TBD", "TBA", "PENDING", "NOSERIAL", "NOTAG", "NOSN"].sort();
    expect(inSql).toEqual(inTs);
    for (const value of inTs) expect(identifierKey(value)).toBeNull();
  });
});

describe("asset states", () => {
  it("keeps lifecycle, operation and assignment apart", () => {
    expect([lifecycleStatus("ASSIGNED"), operationalStatus("ASSIGNED")]).toEqual(["ACTIVE", "IN_SERVICE"]);
    // An assigned laptop under repair keeps its custody.
    expect([lifecycleStatus("IN_REPAIR"), operationalStatus("IN_REPAIR")]).toEqual(["ACTIVE", "UNDER_REPAIR"]);
    expect([lifecycleStatus("LOST"), operationalStatus("LOST")]).toEqual(["INACTIVE", "MISSING"]);
    expect([lifecycleStatus("RETIRED"), operationalStatus("RETIRED")]).toEqual(["RETIRED", "OUT_OF_SERVICE"]);
  });

  it("reads assignment status from the open custody row", () => {
    const base = { employeeId: "e1", locationId: null, assignmentType: "ISSUE", expectedReturnAt: null, receiptAcknowledgedAt: null };
    expect(assignmentStatus(null)).toBe("UNASSIGNED");
    expect(assignmentStatus(base)).toBe("PENDING_ACKNOWLEDGEMENT");
    expect(assignmentStatus({ ...base, receiptAcknowledgedAt: "2026-12-01" })).toBe("ASSIGNED");
    expect(assignmentStatus({ ...base, assignmentType: "LOAN" })).toBe("TEMPORARILY_LOANED");
    expect(assignmentStatus({ ...base, employeeId: null, locationId: "l1" })).toBe("ASSIGNED");
  });

  it("derives verification from history without overwriting it", () => {
    const today = new Date("2026-12-06T12:00:00Z");
    expect(verificationStatus([], today)).toEqual({ status: "NOT_YET_VERIFIED", lastVerifiedAt: null });
    const seen = { observation: "OK", observedAt: "2026-06-01T10:00:00Z", reconciledAt: null, campaignStatus: "CLOSED" };
    expect(verificationStatus([seen], today).status).toBe("VERIFIED");
    expect(verificationStatus([{ ...seen, observedAt: "2025-06-01T10:00:00Z" }], today).status).toBe("VERIFICATION_OVERDUE");
    const missing = { observation: "MISSING", observedAt: "2026-11-01T10:00:00Z", reconciledAt: null, campaignStatus: "CLOSED" };
    const result = verificationStatus([seen, missing], today);
    expect(result.status).toBe("DISCREPANCY");
    // The earlier sighting is still the last time it was seen.
    expect(result.lastVerifiedAt?.toISOString()).toBe("2026-06-01T10:00:00.000Z");
    expect(verificationStatus([seen, { ...missing, reconciledAt: "2026-11-02" }], today).status).toBe("VERIFIED");
    expect(verificationStatus([{ observation: "PENDING", observedAt: null, reconciledAt: null, campaignStatus: "OPEN" }], today).status).toBe(
      "AWAITING_VERIFICATION",
    );
  });

  it("offers every condition the database accepts", () => {
    const schema = readFileSync(path.resolve(__dirname, "../../../../prisma/schema.prisma"), "utf8");
    const block = /enum AssetCondition \{([^}]*)\}/.exec(schema)?.[1] ?? "";
    const values = block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^[A-Z_]+$/.test(line));
    expect([...ASSET_CONDITIONS].sort()).toEqual(values.sort());
  });
});
