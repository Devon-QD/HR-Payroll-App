"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";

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
  closeHref,
  cleanupEligible,
}: EmploymentContractDetailActionsProps) {
  const collectFormRef = useRef<HTMLFormElement>(null);
  const deleteFormRef = useRef<HTMLFormElement>(null);

  const [collectState, collectAction, collectPending] = useActionState(
    markEmploymentContractCollected,
    collectInitial,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteEmploymentContract,
    deleteInitial,
  );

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

  const items: OverflowMenuItem[] = [];

  if (showMarkCollected) {
    items.push({
      key: "collect",
      label: collectPending ? "Saving…" : "Mark as collected",
      disabled: pending,
      onSelect: () => {
        collectFormRef.current?.requestSubmit();
      },
    });
  }

  if (editHref) {
    items.push({
      key: "edit",
      label: "Edit",
      href: editHref,
      disabled: pending,
    });
  }

  if (amendHref) {
    items.push({
      key: "amend",
      label: "Amend",
      href: amendHref,
      disabled: pending,
    });
  }

  if (renewHref) {
    items.push({
      key: "renew",
      label: "Renew",
      href: renewHref,
      disabled: pending,
    });
  }

  items.push({
    key: "hire-exit",
    label: "Hire / exit",
    href: `/people/employees/${employeeId}/lifecycle`,
    separatorBefore: items.length > 0,
    disabled: pending,
  });

  if (closeHref) {
    items.push({
      key: "close",
      label: "Close contract",
      href: closeHref,
      destructive: true,
      separatorBefore: true,
      disabled: pending,
    });
  }

  items.push({
    key: "delete",
    label: deletePending
      ? "Deleting…"
      : cleanupEligible
        ? "Delete expired"
        : "Delete",
    destructive: true,
    separatorBefore: !closeHref,
    disabled: pending,
    onSelect: () => {
      const confirmed = window.confirm(
        cleanupEligible
          ? "Permanently delete this expired contract?\n\nLater expired amendments/renewals in the same chain are deleted too. A current live contract is kept (only the history link is cleared). Related leave data for removed contracts is deleted. Payslips are kept. This cannot be undone."
          : "Permanently delete this employment contract?\n\nDelete only if it was created in error. Prefer Amend for corrections after the contract has been used. This cannot be undone.",
      );
      if (!confirmed) {
        return;
      }
      deleteFormRef.current?.requestSubmit();
    },
  });

  return (
    <>
      <form ref={collectFormRef} action={collectAction} className="hidden">
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="contractId" value={contractId} />
      </form>
      <form ref={deleteFormRef} action={deleteAction} className="hidden">
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="contractId" value={contractId} />
        <input type="hidden" name="confirmed" value="on" />
      </form>
      <OverflowMenu
        label="Contract actions"
        testId="contract-detail-actions"
        items={items}
      />
    </>
  );
}
