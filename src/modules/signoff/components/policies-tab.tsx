import Link from "next/link";

import { Button } from "@/components/ui/button";
import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PolicyDetailsDrawer } from "@/src/modules/signoff/components/policy-forms";
import { PolicyList, SignedList, WaitingList } from "@/src/modules/signoff/components/sign-off-lists";
import { CampaignDrawer, CampaignList } from "@/src/modules/signoff/components/policy-campaigns";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getSignOffPage, listAskablePeople, listCampaigns } from "@/src/modules/signoff/data/get-sign-off";

/**
 * Announcements → Policies: the policies you need to read and sign, those
 * you have signed, and (HR) every policy with its sign-off progress.
 * Contracts are signed in My Profile → Contracts and in Contracts.
 */
export async function PoliciesTab({ capabilities }: { capabilities: UserCapabilities }) {
  const page = await getSignOffPage(capabilities);
  if (!page) return null;
  const organizationId = await getSessionOrganizationId();
  const [campaigns, people] = page.isAdmin && organizationId
    ? await Promise.all([listCampaigns(organizationId), listAskablePeople(organizationId)])
    : [[], []];
  const waiting = page.waiting.filter((item) => item.kind === "policy");
  const signed = page.signed.filter((item) => item.kind === "policy");
  return (
    <div className="space-y-6" data-testid="policies-tab">
      {page.isAdmin && page.audienceOptions ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Button nativeButton={false} variant="ghost" render={<Link href="/reports/people/policies" />}>Report</Button>
          <CampaignDrawer
            policies={page.policies.filter((p) => p.status === "ACTIVE" && p.mode !== "INFO").map((p) => ({ id: p.id, title: p.title }))}
            options={page.audienceOptions}
            people={people}
            today={page.today}
          />
          <PolicyDetailsDrawer options={page.audienceOptions} today={page.today} />
        </div>
      ) : null}
      {page.isStaff ? (
        <>
          <PageSection aria-labelledby="policies-waiting" className="space-y-3">
            <SectionHeading id="policies-waiting">To do{waiting.length ? ` · ${waiting.length}` : ""}</SectionHeading>
            <WaitingList items={waiting} expectedName={page.myName ?? ""} openContractId={null} />
          </PageSection>
          <PageSection aria-labelledby="policies-signed" className="space-y-3">
            <SectionHeading id="policies-signed">Done by you</SectionHeading>
            <SignedList items={signed} />
          </PageSection>
          {page.information.length ? (
            <PageSection aria-labelledby="policies-info" className="space-y-3">
              <SectionHeading id="policies-info">For your information</SectionHeading>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {page.information.map((p) => (
                  <li key={p.id}>
                    <Link href={`/announcements/policies/${p.id}`} className="block px-3 py-2.5 hover:bg-muted/50">
                      <span className="block text-sm font-medium text-heading">{p.title}</span>
                      {p.summary ? <span className="block truncate text-xs text-muted-foreground">{p.summary}</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </PageSection>
          ) : null}
        </>
      ) : null}
      {page.isAdmin ? (
        <PageSection aria-labelledby="policies-all" className="space-y-3">
          <SectionHeading id="policies-all">All policies</SectionHeading>
          <PolicyList policies={page.policies} />
        </PageSection>
      ) : null}
      {page.isAdmin && campaigns.length ? (
        <PageSection aria-labelledby="policies-campaigns" className="space-y-3">
          <SectionHeading id="policies-campaigns">Campaigns</SectionHeading>
          <CampaignList campaigns={campaigns} />
        </PageSection>
      ) : null}
    </div>
  );
}
