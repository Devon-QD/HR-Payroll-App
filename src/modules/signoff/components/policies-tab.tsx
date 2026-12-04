import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PolicyDetailsDrawer } from "@/src/modules/signoff/components/policy-forms";
import { PolicyList, SignedList, WaitingList } from "@/src/modules/signoff/components/sign-off-lists";
import { getSignOffPage } from "@/src/modules/signoff/data/get-sign-off";

/**
 * Announcements → Policies: the policies you need to read and sign, those
 * you have signed, and (HR) every policy with its sign-off progress.
 * Contracts are signed in My Profile → Contracts and in Contracts.
 */
export async function PoliciesTab({ capabilities }: { capabilities: UserCapabilities }) {
  const page = await getSignOffPage(capabilities);
  if (!page) return null;
  const waiting = page.waiting.filter((item) => item.kind === "policy");
  const signed = page.signed.filter((item) => item.kind === "policy");
  return (
    <div className="space-y-6" data-testid="policies-tab">
      {page.isAdmin && page.audienceOptions ? (
        <div className="flex justify-end">
          <PolicyDetailsDrawer options={page.audienceOptions} today={page.today} />
        </div>
      ) : null}
      {page.isStaff ? (
        <>
          <PageSection aria-labelledby="policies-waiting" className="space-y-3">
            <SectionHeading id="policies-waiting">To read and sign{waiting.length ? ` · ${waiting.length}` : ""}</SectionHeading>
            <WaitingList items={waiting} expectedName={page.myName ?? ""} openContractId={null} />
          </PageSection>
          <PageSection aria-labelledby="policies-signed" className="space-y-3">
            <SectionHeading id="policies-signed">Signed by you</SectionHeading>
            <SignedList items={signed} />
          </PageSection>
        </>
      ) : null}
      {page.isAdmin ? (
        <PageSection aria-labelledby="policies-all" className="space-y-3">
          <SectionHeading id="policies-all">All policies</SectionHeading>
          <PolicyList policies={page.policies} />
        </PageSection>
      ) : null}
    </div>
  );
}
