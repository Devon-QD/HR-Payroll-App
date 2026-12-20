import { describe, expect, it } from "vitest";

import { batchSerialProblems, parseSerialLines } from "@/src/modules/assets/lib/serial-lines";

describe("parseSerialLines", () => {
  it("takes one serial per line, and tabs, commas or semicolons from a paste", () => {
    expect(parseSerialLines(" ABC123 \r\nABC124\n\n\tABC125, ABC126;ABC127 ")).toEqual(["ABC123", "ABC124", "ABC125", "ABC126", "ABC127"]);
    expect(parseSerialLines("")).toEqual([]);
  });
});

describe("batchSerialProblems", () => {
  it("catches a serial entered twice, spaces, dashes and case ignored", () => {
    expect(batchSerialProblems(["ABC-123", "abc 123", "XYZ9"])).toEqual([
      { serial: "abc 123", kind: "repeat", message: "abc 123 is the same serial as ABC-123." },
    ]);
    expect(batchSerialProblems(["A1", "A1"])[0].message).toBe("A1 is entered twice.");
  });

  it("catches a serial in both the main and accessory lists", () => {
    expect(batchSerialProblems(["MON1", "PC1"], ["mon-1"])).toMatchObject([{ serial: "mon-1", kind: "repeat" }]);
  });

  it("refuses placeholders such as N/A", () => {
    expect(batchSerialProblems(["N/A", "SN1"])).toMatchObject([{ serial: "N/A", kind: "blank" }]);
  });

  it("finds nothing wrong with a clean batch", () => {
    expect(batchSerialProblems(["SN1", "SN2"], ["MON1", "MON2"])).toEqual([]);
  });
});
