import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Signature } from "lucide-react";

import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { PolicyDetailsDrawer } from "@/src/modules/signoff/components/policy-forms";
import { ContractsToSign, PolicyList, SignedList, WaitingList } from "@/src/modules/signoff/components/sign-off-lists";
import { getSignOffPage } from "@/src/modules/signoff/data/get-sign-off";

export const metadata: Metadata = { title: "Sign-off" };
export const dynamic = "force-dynamic";

/**
 * Sign-off, one page for everyone: what is waiting for your signature and
 * what you have signed; HR also sees every policy's progress and the
 * contracts waiting for a signature.
 */
export default async function SignOffPage({ searchParams }: { searchParams: Promise<{ contract?: string }> }) {
  const [capabilities, { contract }] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  const page = await getSignOffPage(capabilities);
  if (!page) notFound();

  return (
    <PageShell size="lg">
      <PageHeader
        title="Sign-off"
        description="Read and sign your contract and the policies that apply to you. Your typed name is your signature, kept with the date, time and the exact document."
        icon={Signature}
        actions={page.isAdmin && page.audienceOptions ? <PolicyDetailsDrawer options={page.audienceOptions} today={page.today} /> : null}
      />

      {page.isStaff ? (
        <>
          <PageSection aria-labelledby="sign-off-waiting" className="space-y-3">
            <SectionHeading id="sign-off-waiting">
              Waiting for your signature{page.waiting.length ? ` · ${page.waiting.length}` : ""}
            </SectionHeading>
            <WaitingList items={page.waiting} expectedName={page.myName ?? ""} openContractId={contract ?? null} />
          </PageSection>
          <PageSection aria-labelledby="sign-off-signed" className="space-y-3">
            <SectionHeading id="sign-off-signed">Signed by you</SectionHeading>
            <SignedList items={page.signed} />
          </PageSection>
        </>
      ) : null}

      {page.isAdmin ? (
        <PageSection aria-labelledby="sign-off-policies" className="space-y-3">
          <SectionHeading id="sign-off-policies">Policies</SectionHeading>
          <PolicyList policies={page.policies} />
        </PageSection>
      ) : null}

      {page.isSigner ? (
        <PageSection aria-labelledby="sign-off-contracts" className="space-y-3">
          <SectionHeading id="sign-off-contracts">Contracts waiting for a signature</SectionHeading>
          <ContractsToSign contracts={page.contracts} signerName={page.signerName} />
        </PageSection>
      ) : null}
    </PageShell>
  );
}
