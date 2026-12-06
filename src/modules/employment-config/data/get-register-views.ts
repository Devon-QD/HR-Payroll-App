import "server-only";

import { prisma } from "@/lib/prisma";
import { parseRegisterView, type RegisterView } from "@/src/modules/employment-config/lib/config-document";
import { CLASSIC_VIEW } from "@/src/modules/employment-config/lib/templates";
import type { EmploymentConfiguration } from "@/src/modules/employment-config/data/load-employment-config";

export type RegisterViewChoice = RegisterView & {
  /** "org" views come from the published configuration; "user" views are personal. */
  scope: "org" | "user";
  /** URL value (?rv=). */
  key: string;
  isDefault: boolean;
};

/** Prefix for personal view keys in the URL. */
const USER_PREFIX = "u-";

/**
 * The register views a user can choose: the organisation's, then their own.
 * Choosing a view never changes records.
 */
export async function getRegisterViews(
  configuration: EmploymentConfiguration,
  userId: string | null,
): Promise<RegisterViewChoice[]> {
  const register = configuration.document.register;
  const orgViews = register.views.length ? register.views : [CLASSIC_VIEW];
  const out: RegisterViewChoice[] = orgViews.map((view) => ({
    ...view,
    scope: "org",
    key: view.id,
    isDefault: false,
  }));
  if (userId && register.allowPersonalViews) {
    const rows = await prisma.employmentRegisterUserView.findMany({
      where: { userId, organizationId: configuration.organizationId },
      orderBy: { name: "asc" },
    });
    for (const row of rows) {
      const view = parseRegisterView({ ...(row.definition as object), id: row.id, name: row.name });
      if (view) out.push({ ...view, scope: "user", key: `${USER_PREFIX}${row.id}`, isDefault: row.isDefault });
    }
  }
  return out;
}

/** The view to show: the requested one, else the user's default, else the organisation default. */
export function chooseRegisterView(
  views: RegisterViewChoice[],
  requested: string | undefined,
  orgDefaultId: string,
): RegisterViewChoice {
  return (
    views.find((view) => view.key === requested) ??
    views.find((view) => view.scope === "user" && view.isDefault) ??
    views.find((view) => view.scope === "org" && view.id === orgDefaultId) ??
    views[0]
  );
}

/** The view the page shows with no ?rv= (used to keep URLs short). */
export function defaultRegisterViewKey(views: RegisterViewChoice[], orgDefaultId: string): string {
  return chooseRegisterView(views, undefined, orgDefaultId).key;
}
