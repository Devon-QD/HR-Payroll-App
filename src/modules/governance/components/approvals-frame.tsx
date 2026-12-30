import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";

export const APPROVAL_TABS = [
  { id: "policies", label: "Policies", about: "Who approves each kind of request. One policy for everyone: it finds each person's own supervisor." },
  { id: "people", label: "Check people", about: "See who would act on anyone's request, and why. Nothing is created or sent." },
  { id: "exceptions", label: "Exceptions", about: "The few people or groups who differ from the policy, all in one list." },
  { id: "away", label: "When someone is away", about: "What happens when an officer is away, has two steps, or does not answer." },
  { id: "advanced", label: "Advanced", about: "For routes a simple policy cannot describe." },
] as const;
export type ApprovalTab = (typeof APPROVAL_TABS)[number]["id"];
export const approvalTab = (v: unknown): ApprovalTab => APPROVAL_TABS.find((t) => t.id === v)?.id ?? "policies";
export const approvalHref = (tab: ApprovalTab) => (tab === "policies" ? "/settings/approvals" : `/settings/approvals?tab=${tab}`);

/** The one place approvals are managed. */
export function ApprovalsFrame({ tab, full, children }: { tab: ApprovalTab; /** Sees more than the policies. */ full: boolean; children: ReactNode }) {
  return (
    <PageShell size="xl">
      <PageHeader title="Approvals" description={APPROVAL_TABS.find((t) => t.id === tab)!.about} icon={ShieldCheck} />
      {full ? <WorkspaceEntityTabs ariaLabel="Approvals" tabs={APPROVAL_TABS.map((t) => ({ id: t.id, label: t.label, href: approvalHref(t.id), current: t.id === tab }))} /> : null}
      {children}
    </PageShell>
  );
}
