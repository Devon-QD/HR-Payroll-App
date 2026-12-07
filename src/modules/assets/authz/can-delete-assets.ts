import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

/**
 * Permanent deletion is for asset administrators only: holders of the
 * `assets.manage` role permission (system administrators hold it through
 * their role grants). Scoped grants, even with approve_disposal, can retire
 * assets but never delete them.
 */
export function canDeleteAssets(capabilities: Pick<UserCapabilities, "can">): boolean {
  return capabilities.can("assets.manage");
}

/** Typed into the confirmation box; anything else is refused. */
export const DELETE_CONFIRMATION_WORD = "DELETE";
