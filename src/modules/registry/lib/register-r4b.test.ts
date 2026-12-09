import { describe, expect, it } from "vitest";

import { guessMapping, parseImport, parseMapping } from "@/src/modules/registry/lib/import-register";
import { DEFAULT_REGISTER_COLUMNS, cleanViewQuery, parseRegisterColumns, registerColumnsParam } from "@/src/modules/registry/lib/register-columns";

describe("import column matching", () => {
  it("guesses from the usual names and leaves unknown columns out", () => {
    expect(guessMapping(["Ref", "Title", "Type code", "Remarks", "Title"])).toEqual(["reference", "subject", "type", null, null]);
  });

  it("imports with any column names once they are matched", () => {
    const csv = "No.,What,Kind,When\nBN/2025/1,Fees,BN,14/11/2025";
    expect(parseImport(csv).errors.map((e) => e.message)).toContain("Choose the column that holds the reference.");
    const mapping = parseMapping(JSON.stringify(["reference", "subject", "type", "date"]));
    const parsed = parseImport(csv, mapping);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0]).toMatchObject({ reference: "BN/2025/1", subject: "Fees", type: "BN", date: "2025-11-14" });
  });

  it("refuses two columns filling one field, and ignores a mapping of the wrong width", () => {
    const csv = "a,b,c\nX/1,Y,BN";
    expect(parseImport(csv, ["reference", "reference", "type"]).errors[0]?.message).toMatch(/Two columns/);
    expect(parseImport("reference,subject,type\nX/1,Y,BN", ["subject"]).errors).toEqual([]);
    expect(parseMapping("not json")).toBeNull();
    expect(parseMapping(JSON.stringify(["reference", "bogus"]))).toEqual(["reference", null]);
  });
});

describe("register columns", () => {
  it("uses the defaults unless a choice is in the URL", () => {
    expect(parseRegisterColumns(undefined)).toEqual(DEFAULT_REGISTER_COLUMNS);
    expect(parseRegisterColumns("officer,type,bogus")).toEqual(["type", "officer"]);
    expect(parseRegisterColumns("none")).toEqual([]);
    expect(registerColumnsParam(DEFAULT_REGISTER_COLUMNS)).toBeUndefined();
    expect(registerColumnsParam([])).toBe("none");
    expect(registerColumnsParam(["officer", "type"])).toBe("type,officer");
  });
});

describe("saved view queries", () => {
  it("keep register filters only, never the page", () => {
    expect(cleanViewQuery("?query=fees&type=a,b&page=3&evil=1&cols=type")).toBe("query=fees&type=a%2Cb&cols=type");
  });
});
