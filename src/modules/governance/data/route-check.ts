import { CONDITION_FIELDS } from "@/src/modules/governance/lib/contexts";
import { fieldsUsed } from "@/src/modules/governance/lib/explain";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { prisma } from "@/lib/prisma";

export type RouteCheckOptions = { /** Kinds of request some workflow rule names, or that sit under one. */ types: { code: string; name: string }[]; /** Facts the published workflows ask about and nobody can know beforehand. */ asks: { field: string; label: string; type: "number" | "yesno" }[] };

/** Known from the person, the kind of request or their own box. */
const KNOWN = new Set(["days", "amount", "subjectIsOfficer", "leaveCategory", "employmentType", "managementLevel"]);

export async function loadRouteCheckOptions(organizationId: string, contexts: readonly { code: string; name: string; parentCode: string | null }[]): Promise<RouteCheckOptions> {
  const [published, rules] = await Promise.all([loadPublished(organizationId), prisma.governanceRule.findMany({ where: { organizationId, kind: "WORKFLOW", endedAt: null }, select: { contextCode: true } })]);
  const named = new Set(rules.map((r) => r.contextCode)), byCode = new Map(contexts.map((c) => [c.code, c]));
  const covered = (code: string | null, seen = 0): boolean => code != null && seen < 12 && (named.has(code) || covered(byCode.get(code)?.parentCode ?? null, seen + 1));
  const parents = new Set(contexts.map((c) => c.parentCode));
  const used = new Set(fieldsUsed([...published.values()].map((p) => p.graph)));
  return {
    // "All leave" is a heading for the kinds under it, not something anyone asks for.
    types: contexts.filter((c) => covered(c.code) && (!parents.has(c.code) || c.code === "leave.sick") && c.code !== "conflict_of_interest").map((c) => ({ code: c.code, name: c.name })),
    asks: CONDITION_FIELDS.flatMap((f) => (used.has(f.field) && !KNOWN.has(f.field) && f.type !== "text" ? [{ field: f.field, label: f.label, type: f.type }] : [])),
  };
}
