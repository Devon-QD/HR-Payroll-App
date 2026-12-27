/** What the Organisation page may show. Pure. */
import type { Workspace } from "@/src/modules/governance/data/workspace";

/**
 * Board members hold no place in the staff structure, so they are left out for
 * everyone. Someone who may only see the directory gets who reports to whom and
 * nothing about signing, sign-ins, cover or other relationships.
 */
export function forOrganisationPage(w: Workspace, seesGovernance: boolean, changesStructure = false): Workspace {
  const people = w.people.filter((p) => !p.isBoard);
  if (seesGovernance) return { ...w, people };
  return {
    ...w,
    people: people.map((p) => ({ ...p, userId: null, canSignIn: true })),
    contexts: w.contexts.filter((c) => c.code === "administrative"),
    moreContexts: [],
    customTypes: [],
    matrix: Object.fromEntries(people.flatMap((p) => { const cell = w.matrix[p.id]?.administrative; return cell ? [[p.id, { administrative: cell }]] : []; })),
    coverages: [], groups: [], users: [], ...(changesStructure ? {} : { planned: [], acting: [] }),
    problems: w.problems.filter((p) => p.kind !== "RULES"),
  };
}
