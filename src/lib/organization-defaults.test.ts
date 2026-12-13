import { readFileSync, readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

const ADDED = "20270207090000_organization_defaults";

describe("organisation defaults", () => {
  it("are added when a new install starts", () => {
    expect(readFileSync("deploy/first-run/first-run.mjs", "utf8")).toContain("add_organization_defaults");
  });

  // A new install creates its organisation after the migrations, so rows a
  // migration inserts "for every organisation" never reach it.
  it("are extended by any later migration that inserts rows per organisation", () => {
    const missed = readdirSync("prisma/migrations").filter((name) => {
      if (!/^\d/.test(name) || name <= ADDED) return false;
      const sql = readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8").replace(/--.*$/gm, "");
      const perOrganisation = sql.split(";").some((part) => /INSERT\s+INTO/i.test(part) && /(FROM|JOIN)\s+"?core"?\."?organizations/i.test(part));
      return perOrganisation && !/FUNCTION\s+"core"\."add_organization_defaults"/.test(sql);
    });
    expect(missed, 'Also replace the function "core"."add_organization_defaults", or new installs miss these rows.').toEqual([]);
  });
});
