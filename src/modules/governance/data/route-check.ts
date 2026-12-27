import { CONDITION_FIELDS } from "@/src/modules/governance/lib/contexts";
import { factLabel, fieldsUsed } from "@/src/modules/governance/lib/explain";
import type { ContextType } from "@/src/modules/governance/lib/model";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { prisma } from "@/lib/prisma";

export type RouteCheckOptions = { /** Kinds of request some workflow rule names, or that sit under one. */ types: { code: string; name: string }[]; /** Facts the published workflows ask about and nobody can know beforehand. */ asks: { field: string; label: string; type: "number" | "yesno" }[] };

/** Known from the person, the day, the kind of request or their own box. */
const KNOWN = new Set(["days", "amount", "subjectIsOfficer", "officerAvailable", "managementLevel"]);

export async function loadRouteCheckOptions(organizationId: string, contexts: readonly ContextType[]): Promise<RouteCheckOptions> {
  const [published, rules] = await Promise.all([loadPublished(organizationId), prisma.governanceRule.findMany({ where: { organizationId, endedAt: null }, select: { contextCode: true, kind: true } })]);
  const named = new Set(rules.filter((r) => r.kind === "WORKFLOW").map((r) => r.contextCode)), byCode = new Map(contexts.map((c) => [c.code, c]));
  const covered = (code: string | null, seen = 0): boolean => code != null && seen < 12 && (named.has(code) || covered(byCode.get(code)?.parentCode ?? null, seen + 1));
  const parents = new Set(contexts.filter((c) => !c.leaveType).map((c) => c.parentCode));
  const used = fieldsUsed([...published.values()].map((p) => p.graph));
  // One leave type is offered where it can come out differently from its category.
  const own = new Set(rules.map((r) => r.contextCode)), asked = used.includes("leaveType");
  return {
    // "All leave" is a heading for the kinds under it, not something anyone asks for.
    types: contexts.filter((c) => covered(c.code) && (!parents.has(c.code) || c.code === "leave.sick") && c.code !== "conflict_of_interest" && (!c.leaveType || (c.leaveType.isActive && (asked || own.has(c.code))))).map((c) => ({ code: c.code, name: c.name })),
    asks: used.flatMap((key) => {
      const field = CONDITION_FIELDS.find((f) => f.field === key.split(":")[0]);
      return field && field.type !== "text" && !KNOWN.has(field.field) ? [{ field: key, label: factLabel(key), type: field.type }] : [];
    }),
  };
}
