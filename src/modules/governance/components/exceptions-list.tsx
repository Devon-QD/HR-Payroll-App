"use client";

import { useState } from "react";
import { UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DataTable } from "@/src/components/app/collection";
import { ConfirmDialog } from "@/src/components/app/overlays/confirm-dialog";
import { EmptyState } from "@/src/components/app/states/states";
import { endException } from "@/src/modules/governance/actions/policies";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { ExceptionRule } from "@/src/modules/governance/services/policies";

/** Everyone who differs from the policy, and a way back to it. */
export function ExceptionsList({ rows, canManage, canPublish }: { rows: ExceptionRule[]; canManage: boolean; canPublish: boolean }) {
  const [ending, setEnding] = useState<ExceptionRule | null>(null);
  const change = useChange();
  const may = (r: ExceptionRule) => (r.kind === "WORKFLOW" ? canPublish : canManage);
  return (
    <section className="space-y-3" data-testid="policy-exceptions">
      <DataTable
        caption="People and groups who differ from the policy"
        rows={rows}
        getRowId={(r) => r.id}
        empty={<EmptyState icon={UserCheck} title="No exceptions" description="Everyone follows the policies." />}
        columns={[
          { id: "who", header: "Who", card: "title", cell: (r) => <span className="font-medium">{r.who}</span> },
          { id: "what", header: "For", cell: (r) => r.what },
          { id: "goes", header: "Instead", cell: (r) => r.goes },
          { id: "when", header: "When", cell: (r) => (r.to ? `${r.from} to ${r.to}` : `From ${r.from}`) },
          { id: "why", header: "Reason", hideBelow: "lg", cell: (r) => r.reason ?? "" },
          { id: "end", header: "", align: "end", interactive: true, cell: (r) => (may(r) ? <Button type="button" size="sm" variant="outline" onClick={() => { change.clear(); setEnding(r); }}>End<span className="sr-only"> the exception for {r.who}, {r.what}</span></Button> : null) },
        ]}
      />
      <ConfirmDialog
        open={ending != null}
        onOpenChange={(open) => { if (!open) setEnding(null); }}
        title="End this exception?"
        description={ending ? `${ending.who} will follow the policy for ${ending.what.toLowerCase()} like everyone else. The record of the exception is kept.` : ""}
        confirmLabel="End it"
        pending={change.pending}
        onConfirm={() => { if (ending) change.run(() => endException({ id: ending.id, kind: ending.kind }), () => setEnding(null)); }}
      >
        {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      </ConfirmDialog>
    </section>
  );
}
