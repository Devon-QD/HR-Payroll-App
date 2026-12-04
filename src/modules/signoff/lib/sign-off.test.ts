import { describe, expect, it } from "vitest";

import {
  expectedSignature,
  normaliseName,
  signatureCounts,
  signatureMatches,
  signedPercent,
  signOffState,
  validatePolicy,
  validateSignature,
} from "@/src/modules/signoff/lib/sign-off";

const riley = { firstName: "Riley", lastName: "Ramdass-Joseph", preferredName: "Ri", middleName: "Ann" };

describe("typed signatures", () => {
  it("normalises case, accents and spacing", () => {
    expect(normaliseName("  JOSÉ   o'Neil ")).toBe("jose o'neil");
  });

  it("accepts first or preferred name with the last name, with or without the middle name", () => {
    expect(signatureMatches("riley ramdass-joseph", riley)).toBe(true);
    expect(signatureMatches("Ri Ramdass-Joseph", riley)).toBe(true);
    expect(signatureMatches("Riley Ann Ramdass-Joseph", riley)).toBe(true);
  });

  it("refuses other names and empty input", () => {
    expect(signatureMatches("Riley", riley)).toBe(false);
    expect(signatureMatches("Jordan Ramdass-Joseph", riley)).toBe(false);
    expect(signatureMatches("   ", riley)).toBe(false);
  });

  it("hints the preferred name", () => {
    expect(expectedSignature(riley)).toBe("Ri Ramdass-Joseph");
    expect(expectedSignature({ firstName: "Devon", lastName: "Dumas" })).toBe("Devon Dumas");
  });

  it("needs the box ticked and the right name", () => {
    expect(validateSignature({ agreed: false, typedName: "Riley Ramdass-Joseph", person: riley })).toMatch(/Tick/);
    expect(validateSignature({ agreed: true, typedName: "", person: riley })).toMatch(/Type your full name/);
    expect(validateSignature({ agreed: true, typedName: "R R", person: riley })).toMatch(/Ri Ramdass-Joseph/);
    expect(validateSignature({ agreed: true, typedName: "riley ramdass-joseph", person: riley })).toBeNull();
  });
});

describe("policy sign-off state", () => {
  it("counts signatures at or after the baseline", () => {
    expect(signatureCounts(2, 2)).toBe(true);
    expect(signatureCounts(3, 2)).toBe(true);
    expect(signatureCounts(1, 2)).toBe(false);
  });

  it("is signed, waiting or overdue", () => {
    const base = { baselineVersion: 2, today: "2026-12-10" };
    expect(signOffState({ ...base, signedVersion: 2, signBy: "2026-12-01" })).toBe("signed");
    expect(signOffState({ ...base, signedVersion: 1, signBy: null })).toBe("waiting");
    expect(signOffState({ ...base, signedVersion: null, signBy: "2026-12-10" })).toBe("waiting");
    expect(signOffState({ ...base, signedVersion: null, signBy: "2026-12-09" })).toBe("overdue");
  });

  it("shows 100% only when everyone has signed", () => {
    expect(signedPercent(0, 0)).toBe(0);
    expect(signedPercent(199, 200)).toBe(99);
    expect(signedPercent(3, 3)).toBe(100);
    expect(signedPercent(1, 3)).toBe(33);
  });
});

describe("policy form", () => {
  const ok = { title: "Code of conduct", summary: "", audienceKind: "ALL", audienceIds: [], signBy: "", today: "2026-12-10" };
  it("accepts a valid policy", () => {
    expect(validatePolicy(ok)).toEqual([]);
  });
  it("needs a title, a group for a narrowed audience and a future date", () => {
    expect(validatePolicy({ ...ok, title: "a" })[0]).toMatch(/title/);
    expect(validatePolicy({ ...ok, audienceKind: "DEPARTMENT" })[0]).toMatch(/at least one group/);
    expect(validatePolicy({ ...ok, audienceKind: "TEAM" })[0]).toMatch(/who must sign/);
    expect(validatePolicy({ ...ok, signBy: "2026-12-09" })[0]).toMatch(/past/);
  });
});
