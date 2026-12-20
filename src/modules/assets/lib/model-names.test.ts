import { describe, expect, it } from "vitest";

import { canonicalName, editDistance, matchName, mergeSpellings, tidyName } from "@/src/modules/assets/lib/model-names";

const models = mergeSpellings([
  { manufacturer: "HP", name: "LaserJet Pro M404", count: 3 },
  { manufacturer: "hp", name: "laserjet pro  m404", count: 1 },
  { manufacturer: "Dell", name: "OptiPlex 7090", count: 5 },
  { manufacturer: null, name: "ThinkPad T14", count: 2 },
]);

describe("tidyName", () => {
  it("trims and makes runs of spaces one", () => {
    expect(tidyName("  HP   LaserJet \t M404 ")).toBe("HP LaserJet M404");
    expect(tidyName("   ")).toBeNull();
    expect(tidyName(null)).toBeNull();
  });
});

describe("mergeSpellings", () => {
  it("folds spellings of one model and keeps the one used most", () => {
    const hp = models.find((m) => m.name === "LaserJet Pro M404");
    expect(hp).toEqual({ name: "LaserJet Pro M404", count: 4, manufacturer: "HP" });
    expect(models).toHaveLength(3);
  });

  it("keeps the same model name under two makes apart", () => {
    const merged = mergeSpellings([
      { manufacturer: "Dell", name: "7090", count: 1 },
      { manufacturer: "HP", name: "7090", count: 1 },
    ]);
    expect(merged).toHaveLength(2);
  });
});

describe("matchName", () => {
  it("finds the same model whatever the case and spacing", () => {
    expect(matchName("hp laserjet pro m404", models, "HP")).toMatchObject({ kind: "same", name: "LaserJet Pro M404", count: 4 });
    expect(matchName("LaserJet-Pro-M404", models, "hp")).toMatchObject({ kind: "same", exact: false });
    expect(matchName("LaserJet Pro M404", models, "HP")).toMatchObject({ kind: "same", exact: true });
  });

  it("suggests a model with a letter slip or a 0/O mix-up", () => {
    expect(matchName("LaserJet Pro M4O4", models, "HP")).toMatchObject({ kind: "close", candidates: [{ name: "LaserJet Pro M404" }] });
    expect(matchName("Optiplex 7009", models, "Dell")).toMatchObject({ kind: "close", candidates: [{ name: "OptiPlex 7090" }] });
    expect(matchName("LaserJetPro M404", models, "HP")).toMatchObject({ kind: "close" });
  });

  it("leaves out models of another make, but not ones with no make", () => {
    expect(matchName("OptiPlex 7090", models, "HP")).toEqual({ kind: "new" });
    expect(matchName("thinkpad t14", models, "Lenovo")).toMatchObject({ kind: "same", name: "ThinkPad T14" });
  });

  it("calls a genuinely different model new", () => {
    expect(matchName("Latitude 5540", models, "Dell")).toEqual({ kind: "new" });
    expect(matchName("", models, "Dell")).toEqual({ kind: "empty" });
  });

  it("matches makes on their own", () => {
    const makes = mergeSpellings([{ name: "Hewlett Packard", count: 2 }, { name: "Dell", count: 5 }]);
    expect(matchName("hewlett-packard", makes)).toMatchObject({ kind: "same", name: "Hewlett Packard" });
    expect(matchName("Hewlet Packard", makes)).toMatchObject({ kind: "close" });
    // Short names need an exact match: "Del" is not offered "Dell".
    expect(matchName("Del", makes)).toEqual({ kind: "new" });
  });
});

describe("canonicalName", () => {
  it("saves the register's spelling for the same model and the typed one otherwise", () => {
    expect(canonicalName("  hp laserjet pro   m404 ", models, "HP")).toBe("LaserJet Pro M404");
    expect(canonicalName("LaserJet Pro M4O4", models, "HP")).toBe("LaserJet Pro M4O4");
    expect(canonicalName("  New  Model ", models, "HP")).toBe("New Model");
  });
});

describe("editDistance", () => {
  it("counts changes and stops past the limit", () => {
    expect(editDistance("m404", "m400", 2)).toBe(1);
    expect(editDistance("abc", "xyz123", 2)).toBe(3);
  });
});
