import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { GOVERNANCE_VIEW } from "@/src/config/settings-nav.config";
import { todayIsoDate } from "@/src/lib/today";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeavePolicyStudioList } from "@/src/modules/hr/components/leave-policy-studio-list";
import { getLeavePolicyStudio } from "@/src/modules/hr/data/get-leave-policy-studio";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { STUDIO_SECTIONS, studioSection } from "@/src/modules/hr/lib/leave-policy-studio";

export const metadata: Metadata = { title: "Leave Policy Studio" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Leave Policy Studio: one way in to every leave setting. It stores nothing itself. */
export default async function LeavePolicyStudioPage({ searchParams }: { searchParams: Promise<{ section?: string | string[] }> }) {
  await requireLeaveManageAccess();
  const [organizationId, capabilities, query] = await Promise.all([getSessionOrganizationId(), getUserCapabilities(), searchParams]);
  if (!organizationId) return <NotFoundState />;
  const section = studioSection(query.section);
  const content = await getLeavePolicyStudio(section.key, { organizationId, today: todayIsoDate(), seesRoutes: capabilities?.canAny(...GOVERNANCE_VIEW) ?? false });
  return (
    <SettingsSectionChrome title="Leave Policy Studio" description="Every leave setting in one place. Open one to change it.">
      <div className="grid gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Leave policy sections" className="flex flex-wrap gap-1 self-start lg:flex-col" data-testid="leave-policy-studio-nav">
          {STUDIO_SECTIONS.map((item) => (
            <Link
              key={item.key}
              href={`/people/leave/studio?section=${item.key}`}
              aria-current={item.key === section.key ? "page" : undefined}
              className={`rounded-lg px-3 py-2 text-sm ${item.key === section.key ? "bg-primary/10 font-medium text-primary" : "hover:bg-muted"}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5" data-testid="leave-policy-studio-section" data-section={section.key}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[0.9375rem] font-semibold text-heading">{section.label}</h2>
              <p className="text-sm text-muted-foreground">{section.about}</p>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {content.links.map((link) => (
                <Link key={link.href} href={link.href} className="text-primary hover:underline">{link.label}</Link>
              ))}
            </div>
          </div>
          <LeavePolicyStudioList key={section.key} rows={content.rows} empty={content.empty} label={section.label} />
        </section>
      </div>
    </SettingsSectionChrome>
  );
}
