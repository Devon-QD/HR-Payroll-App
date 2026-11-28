import Link from "next/link";
import { CalendarDays, FolderOpen, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";

type EmployeeQuickActionsProps = {
  employeeId: string;
  canManage: boolean;
  canRequestLeave: boolean;
  currentContractId: string | null;
  /** When false, hide Open file (no employee file for this category). */
  showEmployeeFile?: boolean;
  /**
   * Self-service (`/me`) destinations — Request leave + Open file only.
   * Never shows Renew / HR offboarding actions.
   */
  isSelfService?: boolean;
};

/**
 * Compact Overview quick actions beside the timeline.
 * Identity-row ⋮ owns Manage access / New contract / Upload.
 */
export function EmployeeQuickActions({
  employeeId,
  canManage,
  canRequestLeave,
  currentContractId,
  showEmployeeFile = true,
  isSelfService = false,
}: EmployeeQuickActionsProps) {
  const leaveHref = isSelfService
    ? "/me/leave/new"
    : `/people/leave/new?employeeId=${employeeId}`;
  const fileHref = isSelfService
    ? "/me/documents"
    : `/people/employees/${employeeId}/documents`;
  const renewHref =
    !isSelfService && currentContractId
      ? `/people/employees/${employeeId}/contracts/${currentContractId}/renew`
      : null;

  const showLeave = canRequestLeave;
  const showRenew = !isSelfService && canManage && Boolean(renewHref);
  const showFile =
    showEmployeeFile && (isSelfService || canManage);

  if (!showLeave && !showRenew && !showFile) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {showLeave ? (
        <Button
          nativeButton={false}
          size="sm"
          variant="outline"
          render={<Link href={leaveHref} />}
        >
          <CalendarDays />
          Request leave
        </Button>
      ) : null}
      {showRenew && renewHref ? (
        <Button
          nativeButton={false}
          size="sm"
          variant="outline"
          render={<Link href={renewHref} />}
        >
          <RefreshCw />
          Renew
        </Button>
      ) : null}
      {showFile ? (
        <Button
          nativeButton={false}
          size="sm"
          variant="outline"
          render={<Link href={fileHref} />}
        >
          <FolderOpen />
          Open file
        </Button>
      ) : null}
    </div>
  );
}
