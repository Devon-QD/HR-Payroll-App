import Link from "next/link";
import { ScrollText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { AskPersonForPolicies } from "@/src/modules/signoff/components/policy-reader";
import { STATE_BADGE } from "@/src/modules/signoff/components/sign-off-lists";
import { doneLabel } from "@/src/modules/signoff/lib/policy-modes";
import { SIGN_OFF_STATE_LABEL } from "@/src/modules/signoff/lib/sign-off";
import { loadPolicyStandings } from "@/src/modules/signoff/services/policy-standing";

/** HR's view of one person's policies, and asking them for another. */
export async function PersonPoliciesCard({ organizationId, employeeId }: { organizationId: string; employeeId: string }) {
  const all = (await loadPolicyStandings(organizationId, { where: { mode: { not: "INFO" } }, employeeId })).map(({ policy, people }) => ({ policy, person: people.get(employeeId) ?? null }));
  if (all.length === 0) return null;
  const theirs = all.filter((a) => a.person?.standing);
  return (
    <CalmCard icon={ScrollText} title="Policies">
      <div className="space-y-3">
        {theirs.length ? (
          <ul className="divide-y divide-border text-sm" data-testid="person-policies">
            {theirs.map(({ policy, person }) => {
              const standing = person!.standing!;
              const last = person!.signatures.find((s) => !s.returnedAt);
              const settled = standing.state === "signed" || standing.state === "checking";
              return (
                <li key={policy.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/announcements/policies/${policy.id}`} className="font-medium hover:underline">{policy.title}</Link>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {settled && last ? `${doneLabel(last.mode)} ${formatDisplayDate(last.signedAt)}` : standing.due ? `By ${formatDisplayDate(standing.due)}` : null}
                    {standing.state === "signed" ? null : <Badge variant={STATE_BADGE[standing.state]}>{person!.questionOpen ? "Question asked" : standing.optional ? "Optional" : SIGN_OFF_STATE_LABEL[standing.state]}</Badge>}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">They are not asked for any policy yet.</p>}
        <AskPersonForPolicies employeeId={employeeId} today={todayIsoDate()} policies={all.filter((a) => !a.person?.standing).map(({ policy }) => ({ id: policy.id, title: policy.title }))} />
      </div>
    </CalmCard>
  );
}
