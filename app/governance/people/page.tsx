import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { GovernanceFrame } from "@/src/modules/governance/components/governance-frame";
import { requireGovernanceView } from "@/src/modules/governance/data/access";
import { listPeopleAccess } from "@/src/modules/governance/data/people-access";

export const metadata: Metadata = { title: "People and access" };
export const dynamic = "force-dynamic";

export default async function PeopleAccessPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [viewer, params] = await Promise.all([requireGovernanceView(), searchParams]);
  const all = await listPeopleAccess(viewer.organizationId);
  const show = params.show ?? "all";
  const rows = all.filter((r) => (show === "no-account" ? r.employeeId && !r.canSignIn : show === "no-employee" ? !r.employeeId : show === "officers" ? r.authorities.length > 0 : true));
  const filters = [["all", "Everyone"], ["officers", "Holds signing authority"], ["no-account", "No sign-in"], ["no-employee", "Account without an employee"]] as const;
  return (
    <GovernanceFrame area="people" title="People and access" description="Five separate things: the person, their account, their position, their system roles and what they may sign.">
      <nav aria-label="Show" className="flex flex-wrap gap-2">{filters.map(([id, text]) => <Link key={id} href={id === "all" ? "/governance/people" : `/governance/people?show=${id}`} aria-current={show === id ? "page" : undefined} className="rounded-pill border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:bg-tint aria-[current=page]:text-primary">{text}</Link>)}</nav>
      <p className="text-sm text-muted-foreground">Managing people gives no access to their records. Access comes only from system roles, and signing comes only from the route and signing authorities.</p>
      <DataTable
        caption="People, accounts, positions, roles and authority"
        rows={rows}
        getRowId={(r) => r.key}
        empty={<EmptyState icon={Users} title="Nobody here" description="Nobody matches this choice." />}
        columns={[
          { id: "person", header: "Person", card: "title", cell: (r) => <div>{r.employeeId ? <Link className="font-medium underline-offset-4 hover:underline" href={`/people/employees/${r.employeeId}`}>{r.name}</Link> : <span className="font-medium">{r.name}</span>}<p className="text-xs text-muted-foreground">{r.number ?? "Not an employee"}</p></div> },
          { id: "account", header: "Account", cell: (r) => (r.canSignIn ? <Badge variant="success">Active</Badge> : <Badge variant="warning">{r.hasUser ? "Switched off" : "None"}</Badge>) },
          { id: "position", header: "Position", cell: (r) => <div><p>{r.position ?? "None"}</p>{r.extra.length ? <p className="text-xs text-muted-foreground">Also {r.extra.join(", ")}</p> : null}</div> },
          { id: "roles", header: "System roles", hideBelow: "md", cell: (r) => r.roles.join(", ") || "None" },
          { id: "authority", header: "May sign", hideBelow: "lg", cell: (r) => r.authorities.join(", ") || "Only as officer on a route" },
        ]}
      />
    </GovernanceFrame>
  );
}
