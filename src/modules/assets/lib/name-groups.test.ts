import { describe, expect, it } from "vitest";

import { findNameGroups } from "@/src/modules/assets/lib/name-groups";

const rows = [
  { manufacturer: "HP", modelName: "LaserJet Pro M404", count: 3 },
  { manufacturer: "hp", modelName: "laserjet pro  m404", count: 1 },
  { manufacturer: "HP", modelName: "HP LaserJet Pro M404", count: 1 },
  { manufacturer: "HP", modelName: "LaserJet Pro M4O4", count: 1 },
  { manufacturer: "HP", modelName: "LaserJet Pro M405", count: 2 },
  { manufacturer: "Dell", modelName: "OptiPlex 7090", count: 5 },
  { manufacturer: "Dell ", modelName: "Latitude 5540", count: 2 },
  { manufacturer: null, modelName: "ThinkPad T14", count: 1 },
];

describe("findNameGroups", () => {
  it("finds a make written two ways, keeping exact stored values", () => {
    const { makes } = findNameGroups(rows);
    const hp = makes.find((g) => g.spellings.some((s) => s.value === "HP"));
    expect(hp).toMatchObject({ kind: "same", field: "manufacturer", total: 8 });
    expect(hp!.spellings.map((s) => s.value)).toEqual(["HP", "hp"]);
    const dell = makes.find((g) => g.spellings.some((s) => s.value === "Dell"));
    expect(dell!.spellings.map((s) => s.value).sort()).toEqual(["Dell", "Dell "]);
  });

  it("groups one model's spellings under its make, the most used first", () => {
    const { models } = findNameGroups(rows);
    const m404 = models.find((g) => g.spellings[0].value === "LaserJet Pro M404");
    expect(m404).toBeDefined();
    expect(m404!.makeLabel).toBe("HP");
    expect(m404!.makes.sort()).toEqual(["HP", "hp"]);
    // M4O4 and M405 are close, so the group is one to check, not certain.
    expect(m404!.kind).toBe("close");
    expect(m404!.spellings.map((s) => s.value)).toEqual(
      expect.arrayContaining(["LaserJet Pro M404", "laserjet pro  m404", "HP LaserJet Pro M404", "LaserJet Pro M4O4", "LaserJet Pro M405"]),
    );
  });

  it("calls a group certain when every spelling is the same name", () => {
    const { models } = findNameGroups([
      { manufacturer: "Dell", modelName: "OptiPlex 7090", count: 2 },
      { manufacturer: "Dell", modelName: "optiplex-7090", count: 1 },
    ]);
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({ kind: "same", total: 3 });
  });

  it("leaves out names written one way, and groups kept apart", () => {
    const { models } = findNameGroups(rows);
    expect(models.some((g) => g.spellings.some((s) => s.value === "ThinkPad T14"))).toBe(false);
    const kept = new Set(models.map((g) => g.signature));
    expect(findNameGroups(rows, kept).models).toEqual([]);
  });

  it("keeps the same model name under two makes apart", () => {
    const { models } = findNameGroups([
      { manufacturer: "Dell", modelName: "7090", count: 1 },
      { manufacturer: "HP", modelName: "7090", count: 1 },
    ]);
    expect(models).toEqual([]);
  });
});
