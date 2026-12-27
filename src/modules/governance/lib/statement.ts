import type { Officer } from "./authority";
import { ACTION_PAST, type StageAction } from "./model";

export type DecisionWord = StageAction | "REJECT" | "RETURN" | "SEND_BACK";

/**
 * The signature line. Always the person who acted; the officer they acted for
 * is named by position, never shown as the signer.
 */
export function signatureStatement(decision: DecisionWord, actor: { name: string; positionTitle: string | null }, under: Pick<Officer, "capacity" | "onBehalfOf" | "authorityReference">): string {
  const signer = `${ACTION_PAST[decision]} by ${actor.name}${actor.positionTitle ? `, ${actor.positionTitle}` : ""}`;
  const forOfficer = under.onBehalfOf ? (under.onBehalfOf.positionTitle ? `the ${under.onBehalfOf.positionTitle}` : under.onBehalfOf.name) : null;
  const ref = under.authorityReference ? ` ${under.authorityReference}` : "";
  switch (under.capacity) {
    case "TEMPORARY":
      return `${signer}${forOfficer ? `, on behalf of ${forOfficer}` : ""} under temporary signing authority${ref}.`;
    case "ACTING":
      // The position named is the one they act in, not their own.
      return `${ACTION_PAST[decision]} by ${actor.name}, acting ${actor.positionTitle ?? "in the position"}${ref ? `, under${ref}` : ""}.`;
    case "ALTERNATE":
      return `${signer}${forOfficer ? `, as standing alternate for ${forOfficer}` : ", as standing alternate"}${ref ? ` under${ref}` : ""}.`;
    case "EQUIVALENT":
      return `${signer}, as an authorised equivalent manager${forOfficer ? ` in place of ${forOfficer}` : ""}${ref ? ` under${ref}` : ""}.`;
    case "SUPERIOR":
      return `${signer}, as a superior officer${forOfficer ? ` in place of ${forOfficer}` : ""}${ref ? ` under${ref}` : ""}.`;
    case "MANUAL":
      return `${signer}, assigned by an administrator${forOfficer ? ` in place of ${forOfficer}` : ""}.`;
    default:
      return `${signer}${ref ? ` under signing authority${ref}` : ""}.`;
  }
}
