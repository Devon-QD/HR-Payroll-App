import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BradfordBandsForm } from "@/src/modules/hr/components/bradford-bands-form";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BRADFORD_BANDS_SETTING, parseBradfordBands } from "@/src/modules/reports/lib/leave-report-math";

export const metadata: Metadata = { title: "Absence patterns" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Absence patterns: how the leave register labels Bradford scores. */
export default async function AbsencePatternsPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;

  const setting = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: BRADFORD_BANDS_SETTING } },
    select: { value: true, status: true },
  });
  const saved = setting?.status === "ACTIVE";

  return (
    <SettingsSectionChrome
      title="Absence patterns"
      description="How the leave register labels each person's sick-leave Bradford score. Labels only: nothing happens automatically."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        {saved ? null : (
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="bradford-bands-unsaved">
            Not set yet: the leave register uses the starting bands below until you save.
          </p>
        )}
        <BradfordBandsForm bands={parseBradfordBands(saved ? setting!.value : null)} saved={saved} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm text-muted-foreground">
          <p>
            <strong className="font-medium text-heading">Bradford score</strong> = times off × times off × total days,
            for sick leave in the period chosen. Many short absences score higher than one long one: 5 separate days off
            score 125, one 10-day absence scores 10.
          </p>
          <p>Leave next to each other, including across a weekend or public holiday, counts as one time off.</p>
          <p>
            The score and the weekend figure are shown only to people who manage leave or people. See them in the{" "}
            <Link href="/reports/people/leave-register" className="text-primary hover:underline">
              Leave register
            </Link>
            .
          </p>
        </div>
      </section>
    </SettingsSectionChrome>
  );
}
