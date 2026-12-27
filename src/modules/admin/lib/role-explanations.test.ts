import { describe, expect, it } from "vitest";

import { allRoleTemplates, permissions } from "@/prisma/access-catalog";
import { ROLE_EXPLANATIONS, sortRolesForPeople } from "@/src/modules/admin/lib/role-explanations";

const allCodes: string[] = permissions.map((permission) => permission.code);
/** Held back from System Administrator on purpose (HR Officer only). */
const PRIVATE_HR = ["leave.medical.view", "cases.manage", "desk.confidential"];

function granted(roleCode: string): Set<string> {
  if (roleCode === "SYSTEM_ADMINISTRATOR") {
    return new Set(allCodes.filter((code) => !PRIVATE_HR.includes(code)));
  }
  const template = allRoleTemplates.find((item) => item.code === roleCode);
  if (!template) throw new Error(`no template ${roleCode}`);
  return new Set(template.permissionCodes);
}

describe("role explanations", () => {
  it("explain exactly the 10 roles on offer", () => {
    const onOffer = allRoleTemplates
      .filter((template) => !template.legacy && !template.retired)
      .map((template) => template.code);
    expect(Object.keys(ROLE_EXPLANATIONS).sort()).toEqual([...onOffer, "SYSTEM_ADMINISTRATOR"].sort());
    expect(Object.keys(ROLE_EXPLANATIONS)).toHaveLength(10);
  });

  it.each(Object.entries(ROLE_EXPLANATIONS))("%s: every line is true of the role", (code, explanation) => {
    const held = granted(code);
    const untrue: string[] = [];
    for (const line of [...explanation.can, ...explanation.cannot]) {
      if (!line.permissions?.length && !line.rule) untrue.push(`${line.text}: nothing behind it`);
      for (const permission of line.permissions ?? []) {
        if (!allCodes.includes(permission)) untrue.push(`${line.text}: no such permission ${permission}`);
      }
    }
    for (const line of explanation.can) {
      const missing = (line.permissions ?? []).filter((permission) => !held.has(permission));
      if (missing.length) untrue.push(`can "${line.text}" lacks ${missing.join(", ")}`);
    }
    for (const line of explanation.cannot) {
      const has = (line.permissions ?? []).filter((permission) => held.has(permission));
      if (has.length) untrue.push(`cannot "${line.text}" but has ${has.join(", ")}`);
    }
    expect(untrue).toEqual([]);
  });

  it("list least access first, then the organisation's own roles by name", () => {
    const sorted = sortRolesForPeople([
      { code: "Z", name: "Zebra" },
      { code: "SYSTEM_ADMINISTRATOR", name: "System Administrator" },
      { code: "A", name: "Apple" },
      { code: "EMPLOYEE", name: "Employee" },
    ]);
    expect(sorted.map((role) => role.name)).toEqual(["Employee", "System Administrator", "Apple", "Zebra"]);
  });
});
