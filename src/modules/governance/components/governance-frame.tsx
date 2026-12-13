import type { ReactNode } from "react";
import { Workflow } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";

const TABS = [
  { id: "chart", label: "Organisation chart" },
  { id: "structure", label: "Structure" },
  { id: "people", label: "People and access" },
  { id: "relationships", label: "Relationships" },
  { id: "authority", label: "Authority" },
  { id: "studio", label: "Workflow Studio" },
] as const;

/** Header and tabs shared by the governance pages. */
export function GovernanceFrame({ area, title, description, actions, children, limited = false }: { area: (typeof TABS)[number]["id"] | "settings"; title: string; description: string; actions?: ReactNode; children: ReactNode; /** Officers who only arrange cover see no other page. */ limited?: boolean }) {
  return (
    <PageShell size="xl">
      <PageHeader title={title} description={description} icon={Workflow} actions={actions} />
      {limited ? null : (
        <WorkspaceEntityTabs shellDuplicate ariaLabel="Governance" tabs={TABS.map((t) => ({ ...t, href: `/governance/${t.id}`, current: t.id === area }))} moreItems={[{ id: "settings", label: "Approval policy", href: "/governance/settings", current: area === "settings" }]} />
      )}
      {children}
    </PageShell>
  );
}
