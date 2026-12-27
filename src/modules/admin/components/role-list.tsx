import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { RoleExplanationView } from "@/src/modules/admin/components/role-explanation-view";
import type { AccessRoleListItem } from "@/src/modules/admin/data/get-access-administration";
import {
  roleExplanation,
  sortRolesForPeople,
} from "@/src/modules/admin/lib/role-explanations";

const NAMES_SHOWN = 4;

function holdersLine(holders: AccessRoleListItem["holders"]): string {
  if (holders.length === 0) return "Nobody has this role";
  const names = holders.slice(0, NAMES_SHOWN).map((holder) => holder.name);
  const more = holders.length - names.length;
  return more > 0 ? `${names.join(", ")} and ${more} more` : names.join(", ");
}

/** The roles on offer, each explained; retired ones folded away underneath. */
export function RoleList({ roles }: { roles: AccessRoleListItem[] }) {
  const inUse = sortRolesForPeople(roles.filter((role) => role.isActive));
  const retired = sortRolesForPeople(roles.filter((role) => !role.isActive));

  return (
    <section aria-labelledby="roles-heading">
      <h2 id="roles-heading" className="sr-only">
        Roles
      </h2>

      {inUse.length === 0 ? (
        <HubEmptyState message="No roles set up yet." />
      ) : (
        <ul className="divide-y divide-border">
          {inUse.map((role) => {
            const explanation = roleExplanation(role.code);
            const summary = explanation?.summary ?? role.description;
            return (
              <li key={role.id} className="py-6 first:pt-0" data-role-code={role.code}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-heading">
                    <Link
                      href={`/administration/access/roles/${role.id}`}
                      className="hover:underline"
                    >
                      {role.name}
                    </Link>
                  </h3>
                  {role.isSystem ? null : <Badge variant="outline">Your own role</Badge>}
                </div>
                {summary ? <p className="mt-1 text-sm">{summary}</p> : null}
                <p className="mt-1 text-sm text-muted-foreground">{holdersLine(role.holders)}</p>
                {explanation ? (
                  <RoleExplanationView explanation={explanation} className="mt-4 max-w-4xl" />
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Open the role to see everything it allows.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {retired.length > 0 ? (
        <details className="mt-6 border-t border-border pt-4">
          <summary className="cursor-pointer text-sm font-medium">
            Old roles ({retired.length})
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">
            Switched off. They give nobody access and are kept for history only.
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {retired.map((role) => (
              <li key={role.id}>
                <Link
                  href={`/administration/access/roles/${role.id}`}
                  className="text-muted-foreground hover:text-foreground hover:underline"
                >
                  {role.name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
