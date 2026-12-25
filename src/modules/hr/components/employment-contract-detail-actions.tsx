"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import {
  confirmCopy,
  useConfirm,
} from "@/src/components/app/overlays/confirm-dialog";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import {
  deleteEmploymentContract,
  type DeleteEmploymentContractState,
} from "@/src/modules/hr/actions/delete-employment-contract";
import {
  markEmploymentContractCollected,
  type MarkContractCollectedState,
} from "@/src/modules/hr/actions/mark-employment-contract-collected";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const collectInitial: MarkContractCollectedState = {
  status: "idle",
  message: "",
};

const deleteInitial: DeleteEmploymentContractState = {
  status: "idle",
  message: "",
};

type EmploymentContractDetailActionsProps = {
  employeeId: string;
  contractId: string;
  showMarkCollected: boolean;
  editHref: string | null;
  amendHref: string | null;
  renewHref: string | null;
  /** Set while a probation still needs a decision. */
  probationHref: string | null;
  closeHref: string | null;
  cleanupEligible: boolean;
};

/**
 * Identity-row ⋮ menu for contract detail — replaces the mismatched inline
 * button cluster (edit / amend / renew / close / collect / delete).
 */
export function EmploymentContractDetailActions({
  employeeId,
  contractId,
  showMarkCollected,
  editHref,
  amendHref,
  renewHref,
  probationHref,
  closeHref,
  cleanupEligible,
}: EmploymentContractDetailActionsProps) {
  const deletionAllowed = useRecordDeletionAllowed();
  const collectFormRef = useRef<HTMLFormElement>(null);
  const deleteFormRef = useRef<HTMLFormElement>(null);

  const [collectState, collectAction, collectPending] = useKeepValuesFormAction(
    markEmploymentContractCollected,
    collectInitial, { resetOnSuccess: true },
  );
  const [deleteState, deleteAction, deletePending] = useKeepValuesFormAction(
    deleteEmploymentContract,
    deleteInitial, { resetOnSuccess: true },
  );
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    if (collectState.status === "error") {
      toast.error(collectState.message);
    }
    if (collectState.status === "success") {
      toast.success(collectState.message);
    }
  }, [collectState]);

  useEffect(() => {
    if (deleteState.status === "error") {
      toast.error(deleteState.message);
    }
  }, [deleteState]);

  const pending = collectPending || deletePending;

  // Event handlers (not render-time code) are the only place refs are read.
  function submitCollect() {
    collectFormRef.current?.requestSubmit();
  }

  async function confirmAndDelete() {
    const confirmed = await confirm({
      ...confirmCopy(
        cleanupEligible
          ? "Permanently delete this expired contract?\n\nLater expired amendments/renewals in the same chain are deleted too. A current live contract is kept (only the history link is cleared). Related leave data for removed contracts is deleted. Payslips are kept. This cannot be undone."
          : "Permanently delete this employment contract?\n\nDelete only if it was created in error. Prefer Amend for corrections after the contract has been used. This cannot be undone.",
      ),
      confirmLabel: "Delete contract",
      tone: "destructive",
    });
    if (!confirmed) {
      return;
    }
    deleteFormRef.current?.requestSubmit();
  }

  const hasLeadingItems = Boolean(
    showMarkCollected || editHref || amendHref || renewHref || probationHref,
  );

  // Built as one literal (no push calls) so React can see the ref-reading
  // handlers are only invoked on select, never during render.
  const items: OverflowMenuItem[] = [
    ...(showMarkCollected
      ? [
          {
            key: "collect",
            label: collectPending ? "Saving…" : "Mark as collected",
            disabled: pending,
            onSelect: submitCollect,
          },
        ]
      : []),
    ...(editHref
      ? [{ key: "edit", label: "Edit", href: editHref, disabled: pending }]
      : []),
    ...(amendHref
      ? [{ key: "amend", label: "Amend", href: amendHref, disabled: pending }]
      : []),
    ...(renewHref
      ? [{ key: "renew", label: "Renew", href: renewHref, disabled: pending }]
      : []),
    ...(probationHref
      ? [{ key: "probation", label: "Probation decision", href: probationHref, disabled: pending }]
      : []),
    {
      key: "hire-exit",
      label: "Joining and leaving",
      href: `/people/employees/${employeeId}/lifecycle`,
      separatorBefore: hasLeadingItems,
      disabled: pending,
    },
    ...(closeHref
      ? [
          {
            key: "close",
            label: "Close contract",
            href: closeHref,
            destructive: true,
            separatorBefore: true,
            disabled: pending,
          },
        ]
      : []),
    // Settings → Security switches: no Delete while deleting is off.
    ...(deletionAllowed
      ? [
          {
            key: "delete",
            label: deletePending
              ? "Deleting…"
              : cleanupEligible
                ? "Delete expired"
                : "Delete",
            destructive: true,
            separatorBefore: !closeHref,
            disabled: pending,
            onSelect: confirmAndDelete,
          },
        ]
      : []),
  ];

  return (
    <>
      <form ref={collectFormRef} onSubmit={collectAction} className="hidden">
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="contractId" value={contractId} />
      </form>
      <form ref={deleteFormRef} onSubmit={deleteAction} className="hidden">
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="contractId" value={contractId} />
        <input type="hidden" name="confirmed" value="on" />
      </form>
      <OverflowMenu
        label="Contract actions"
        testId="contract-detail-actions"
        items={items}
      />
      {confirmDialog}
    </>
  );
}
