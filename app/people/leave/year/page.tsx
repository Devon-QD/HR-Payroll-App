import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveCountingSettingsForm } from "@/src/modules/hr/components/leave-counting-settings-form";
import { LeaveYearSettingsForm } from "@/src/modules/hr/components/leave-year-settings-form";
import { getLeaveYearSettings } from "@/src/modules/hr/data/get-leave-year-settings";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { LEAVE_YEAR_BASIS_LABELS } from "@/src/modules/hr/lib/leave-year";

export const metadata: Metadata = { title: "Leave year" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Leave year: contract period, contract year, calendar year or anniversary. */
export default async function LeaveYearPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const settings = await getLeaveYearSettings(organizationId);

  return (
    <SettingsSectionChrome
      title="Leave year"
      description="When each year's leave starts and ends. Unused leave above a leave type's carry-over limit is lost when the year ends."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <LeaveYearSettingsForm basis={settings.basis} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm text-muted-foreground">
          <p className="font-medium text-heading">How it works</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Permanent staff (contracts with no end date) get a new leave
              balance as each leave year starts. Someone who joins mid-year
              gets a part year, pro-rated when the entitlement rule says so.
            </li>
            <li>
              At the end of each leave year, unused leave up to the leave
              type&apos;s carry-over limit moves into the next year; the rest
              is lost and shows in the leave history as expired.
            </li>
            <li>
              Contract year: fixed-term staff get one balance per contract
              year (a 3-year contract has three). Vacation can roll into the
              next contract year, but never past the end of the contract:
              anything unused when the contract ends is lost, unless the leave
              type carries into a renewed contract.
            </li>
            <li>
              A change applies to leave balances created from now on. Leave
              years already open, and every fixed-term contract&apos;s
              existing balance, stay exactly as they are.
            </li>
          </ul>
          {settings.overrides.length > 0 ? (
            <div className="pt-2">
              <p className="font-medium text-heading">
                Leave types with their own leave year
              </p>
              <ul className="list-disc space-y-1 pl-5">
                {settings.overrides.map((type) => (
                  <li key={type.id}>
                    <Link
                      href={`/people/leave/types/${type.id}/edit`}
                      className="underline underline-offset-2"
                    >
                      {type.name}
                    </Link>
                    : {LEAVE_YEAR_BASIS_LABELS[type.basis]}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="pt-2 text-xs">
              A leave type can use a different leave year: set it on the leave
              type (Settings → Leave types).
            </p>
          )}
        </div>
      </section>
      <section className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5" data-testid="leave-counting">
        <div>
          <h2 className="text-base font-semibold text-heading">Counting service</h2>
          <p className="text-sm text-muted-foreground">
            Applies to leave balances created from now on. Balances already created stay as they are.
          </p>
        </div>
        <LeaveCountingSettingsForm counting={settings.counting} />
      </section>
    </SettingsSectionChrome>
  );
}
